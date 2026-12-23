param(
    [string]$ManifestPath = "",
    [string]$PdfPath = "",
    [string]$OutDir = "",
    [int]$PageWidth = 1150,
    [int]$QrWidth = 600,
    [int]$JpegQuality = 80,
    [string]$CropsJson = "[]"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing

[Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
})[0]

function AwaitOp($op, $type) {
    $m = $asTaskGeneric.MakeGenericMethod($type)
    $t = $m.Invoke($null, @($op))
    $t.Wait()
    return $t.Result
}

function AwaitAct($op) {
    $t = $asTaskAction.Invoke($null, @($op))
    $t.Wait()
}

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class QrTrimmer {
    public static Bitmap TrimAndPad(Bitmap bmp) {
        int w = bmp.Width, h = bmp.Height;
        Rectangle rect = new Rectangle(0, 0, w, h);
        BitmapData data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        int stride = data.Stride;
        byte[] buf = new byte[stride * h];
        Marshal.Copy(data.Scan0, buf, 0, buf.Length);
        bmp.UnlockBits(data);

        int minX = w, minY = h, maxX = -1, maxY = -1;
        for (int y = 0; y < h; y++) {
            int row = y * stride;
            for (int x = 0; x < w; x++) {
                int i = row + x * 3;
                double lum = 0.114 * buf[i] + 0.587 * buf[i + 1] + 0.299 * buf[i + 2];
                if (lum < 215.0) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < minX || maxY < minY) return (Bitmap)bmp.Clone();
        int cw = maxX - minX + 1;
        int ch = maxY - minY + 1;
        int pad = Math.Max(16, (int)Math.Round(Math.Max(cw, ch) * 0.08));
        Bitmap outBmp = new Bitmap(cw + pad * 2, ch + pad * 2, PixelFormat.Format24bppRgb);
        using (Graphics g = Graphics.FromImage(outBmp)) {
            g.Clear(Color.White);
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.DrawImage(bmp, new Rectangle(pad, pad, cw, ch), new Rectangle(minX, minY, cw, ch), GraphicsUnit.Pixel);
        }
        return outBmp;
    }

    public static Bitmap ResizeMaxWidth(Bitmap bmp, int maxW) {
        if (bmp.Width <= maxW) return (Bitmap)bmp.Clone();
        int nw = maxW;
        int nh = Math.Max(1, (int)Math.Round((double)bmp.Height * nw / bmp.Width));
        Bitmap outBmp = new Bitmap(nw, nh, PixelFormat.Format24bppRgb);
        using (Graphics g = Graphics.FromImage(outBmp)) {
            g.Clear(Color.White);
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.SmoothingMode = SmoothingMode.HighQuality;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawImage(bmp, new Rectangle(0, 0, nw, nh), new Rectangle(0, 0, bmp.Width, bmp.Height), GraphicsUnit.Pixel);
        }
        return outBmp;
    }
}
"@

function TrimAndPadQr([System.Drawing.Bitmap]$bmp) {
    return [QrTrimmer]::TrimAndPad($bmp)
}

$bmpEncoderId = [Windows.Graphics.Imaging.BitmapEncoder]::BmpEncoderId
$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
$script:winrtDpiScale = $null

function EnsureWinrtScale($samplePage) {
    if ($null -ne $script:winrtDpiScale) { return }
    $pOpts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
    $pOpts.DestinationWidth = [uint32]64
    $pOpts.BitmapEncoderId = $bmpEncoderId
    $pOut = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    AwaitAct ($samplePage.RenderToStreamAsync($pOut, $pOpts))
    $pOut.Seek(0)
    $pNet = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($pOut)
    $pBmp = New-Object System.Drawing.Bitmap($pNet)
    $script:winrtDpiScale = [Math]::Max(0.5, [double]$pBmp.Width / 64.0)
    $pBmp.Dispose()
    $pNet.Dispose()
    $pOut.Dispose()
}

function RenderOnePdf([string]$pdfPathIn, [string]$outDirIn, [int]$pgW, [int]$qrW, [int]$jpgQ, [object[]]$cropsIn) {
    New-Item -ItemType Directory -Force -Path $outDirIn | Out-Null
    $fullPdf = (Resolve-Path $pdfPathIn).Path
    $fs = [System.IO.File]::OpenRead($fullPdf)
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    $doc = AwaitOp ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($ras)) ([Windows.Data.Pdf.PdfDocument])
    $pageCount = [int]$doc.PageCount

    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$jpgQ)

    $pageList = New-Object System.Collections.Generic.List[object]
    for ($i = 0; $i -lt $pageCount; $i++) {
        $pageNum = $i + 1
        $page = $doc.GetPage([uint32]$i)
        EnsureWinrtScale $page

        $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
        $opts.DestinationWidth = [uint32][Math]::Max(1, [Math]::Round($pgW / $script:winrtDpiScale))
        $opts.BitmapEncoderId = $bmpEncoderId
        $outStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
        AwaitAct ($page.RenderToStreamAsync($outStream, $opts))
        $outStream.Seek(0)
        $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($outStream)
        $bmp = New-Object System.Drawing.Bitmap($netStream)
        $w = $bmp.Width
        $h = $bmp.Height
        $jpgName = "page_$pageNum.jpg"
        $jpgPath = Join-Path $outDirIn $jpgName
        $bmp.Save($jpgPath, $jpegCodec, $encParams)
        $bmp.Dispose()
        $netStream.Dispose()
        $outStream.Dispose()
        $pageList.Add(@{ page = $pageNum; file = $jpgName; width = $w; height = $h })

        # Render crisp QR crops directly via SourceRect (zero-copy stream)
        $pageCrops = @($cropsIn | Where-Object { [int]$_.page -eq $pageNum })
        if ($pageCrops.Count -gt 0) {
            $pw = [double]$page.Size.Width
            $ph = [double]$page.Size.Height
            foreach ($cr in $pageCrops) {
                $sx = [Math]::Max(0.0, [double]$cr.x * $pw)
                $sy = [Math]::Max(0.0, [double]$cr.y * $ph)
                $sw = [Math]::Min($pw - $sx, [double]$cr.w * $pw)
                $sh = [Math]::Min($ph - $sy, [double]$cr.h * $ph)
                $hiOpts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
                $hiOpts.SourceRect = New-Object Windows.Foundation.Rect($sx, $sy, $sw, $sh)
                $hiOpts.DestinationWidth = [uint32][Math]::Max(64, [Math]::Round($qrW / $script:winrtDpiScale))
                $hiOpts.BitmapEncoderId = $bmpEncoderId
                $hiStream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
                AwaitAct ($page.RenderToStreamAsync($hiStream, $hiOpts))
                $hiStream.Seek(0)
                $hiNet = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($hiStream)
                $hiBmp = New-Object System.Drawing.Bitmap($hiNet)
                $trimmed = TrimAndPadQr $hiBmp
                $qrOutPath = Join-Path $outDirIn $cr.out
                $trimmed.Save($qrOutPath, [System.Drawing.Imaging.ImageFormat]::Png)
                $trimmed.Dispose()
                $hiBmp.Dispose()
                $hiNet.Dispose()
                $hiStream.Dispose()
            }
        }
        $page.Dispose()
    }

    $encParams.Dispose()
    $ras.Dispose()
    $fs.Dispose()
    return @{ pageCount = $pageCount; pages = $pageList.ToArray() }
}

function RenderOneImage([string]$imgPathIn, [string]$outDirIn, [int]$pgW, [int]$jpgQ, [object[]]$cropsIn) {
    New-Item -ItemType Directory -Force -Path $outDirIn | Out-Null
    $fullImg = (Resolve-Path $imgPathIn).Path
    $srcBmp = New-Object System.Drawing.Bitmap($fullImg)

    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$jpgQ)

    $pageBmp = [QrTrimmer]::ResizeMaxWidth($srcBmp, $pgW)
    $w = $pageBmp.Width
    $h = $pageBmp.Height
    $jpgName = "page_1.jpg"
    $jpgPath = Join-Path $outDirIn $jpgName
    $pageBmp.Save($jpgPath, $jpegCodec, $encParams)
    $pageBmp.Dispose()

    foreach ($cr in $cropsIn) {
        $rx = [Math]::Max(0, [int][Math]::Floor([double]$cr.x * $srcBmp.Width))
        $ry = [Math]::Max(0, [int][Math]::Floor([double]$cr.y * $srcBmp.Height))
        $rw = [Math]::Min($srcBmp.Width - $rx, [int][Math]::Ceiling([double]$cr.w * $srcBmp.Width))
        $rh = [Math]::Min($srcBmp.Height - $ry, [int][Math]::Ceiling([double]$cr.h * $srcBmp.Height))
        $rect = New-Object System.Drawing.Rectangle($rx, $ry, $rw, $rh)
        $sub = $srcBmp.Clone($rect, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $trimmed = TrimAndPadQr $sub
        $qrOutPath = Join-Path $outDirIn $cr.out
        $trimmed.Save($qrOutPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $trimmed.Dispose()
        $sub.Dispose()
    }

    $encParams.Dispose()
    $srcBmp.Dispose()
    return @{ pageCount = 1; pages = @(@{ page = 1; file = $jpgName; width = $w; height = $h }) }
}

if ($ManifestPath) {
    $rawManifest = [System.IO.File]::ReadAllText((Resolve-Path $ManifestPath).Path, [System.Text.Encoding]::UTF8)
    $manifest = $rawManifest | ConvertFrom-Json
    $jobs = @($manifest.jobs)
    $results = @{}
    foreach ($job in $jobs) {
        $pgW = if ($null -ne $job.pageWidth) { [int]$job.pageWidth } else { $PageWidth }
        $qrW = if ($null -ne $job.qrWidth) { [int]$job.qrWidth } else { $QrWidth }
        $jpgQ = if ($null -ne $job.jpegQuality) { [int]$job.jpegQuality } else { $JpegQuality }
        $jobCrops = @()
        if ($null -ne $job.crops) { $jobCrops = @($job.crops) }
        if ($job.kind -eq "image" -or ($null -ne $job.imagePath -and $job.imagePath -ne "")) {
            $imgP = if ($job.imagePath) { $job.imagePath } else { $job.pdfPath }
            $results[[string]$job.id] = RenderOneImage $imgP $job.outDir $pgW $jpgQ $jobCrops
        } else {
            $results[[string]$job.id] = RenderOnePdf $job.pdfPath $job.outDir $pgW $qrW $jpgQ $jobCrops
        }
    }
    Write-Output ($results | ConvertTo-Json -Depth 6 -Compress)
} else {
    if (-not $PdfPath -or -not $OutDir) {
        throw "Either -ManifestPath or both -PdfPath and -OutDir are required."
    }
    $crops = @()
    if ($CropsJson -and $CropsJson.Trim() -ne "[]") {
        $parsed = $CropsJson | ConvertFrom-Json
        if ($parsed -is [System.Array]) { $crops = $parsed } elseif ($null -ne $parsed) { $crops = @($parsed) }
    }
    $result = RenderOnePdf $PdfPath $OutDir $PageWidth $QrWidth $JpegQuality $crops
    Write-Output ($result | ConvertTo-Json -Depth 5 -Compress)
}
