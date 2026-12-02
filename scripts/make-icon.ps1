# 클로버 전용 아이콘(assets/icon.ico · icon.png)을 그린다 — 크림 둥근 바탕 · 파스텔 초록 세잎클로버(꽃말 「행복」) · 줄기
# 다시 그릴 때: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-icon.ps1 -OutDir assets
param([Parameter(Mandatory = $true)][string]$OutDir)

Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function New-Color([string]$hex, [int]$alpha = 255) {
  $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
  return [System.Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
}

function Draw-Clover([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $s = [double]$size

  # 크림 둥근 네모 바탕
  $r = $s * 0.24
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $w = $s - 1
  $path.AddArc(0, 0, $r * 2, $r * 2, 180, 90)
  $path.AddArc($w - $r * 2, 0, $r * 2, $r * 2, 270, 90)
  $path.AddArc($w - $r * 2, $w - $r * 2, $r * 2, $r * 2, 0, 90)
  $path.AddArc(0, $w - $r * 2, $r * 2, $r * 2, 90, 90)
  $path.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush (New-Color '#fffaf2')), $path)
  $g.DrawPath((New-Object System.Drawing.Pen((New-Color '#e6dac8'), [float]([Math]::Max(1, $s / 48)))), $path)

  # 킷 좌표계(-36..36)를 아이콘 안쪽 82% 에 맞춘다
  $k = ($s * 0.82) / 72.0
  $g.TranslateTransform([float]($s / 2), [float]($s / 2 - $s * 0.02))
  $g.ScaleTransform([float]$k, [float]$k)

  # 줄기
  $stem = New-Object System.Drawing.Pen((New-Color '#4f9a73'), [float]4.5)
  $stem.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $stem.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawBezier($stem, [float]2, [float]4, [float]6, [float]14, [float]10, [float]22, [float]18, [float]30)

  # 잎 하나(킷 #leaf: M0 0 C -15 -7 -21 -21 -11 -28 C -5 -32 0 -28 0 -23 C 0 -28 5 -32 11 -28 C 21 -21 15 -7 0 0 Z)
  $fills = @('#7cc19b', '#86c9a4', '#7cc19b')
  $angles = @(-60, 60, 180)
  for ($n = 0; $n -lt 3; $n++) {
    $leaf = New-Object System.Drawing.Drawing2D.GraphicsPath
    $leaf.AddBezier([float]0, [float]0, [float]-15, [float]-7, [float]-21, [float]-21, [float]-11, [float]-28)
    $leaf.AddBezier([float]-11, [float]-28, [float]-5, [float]-32, [float]0, [float]-28, [float]0, [float]-23)
    $leaf.AddBezier([float]0, [float]-23, [float]0, [float]-28, [float]5, [float]-32, [float]11, [float]-28)
    $leaf.AddBezier([float]11, [float]-28, [float]21, [float]-21, [float]15, [float]-7, [float]0, [float]0)
    $leaf.CloseFigure()
    $m = New-Object System.Drawing.Drawing2D.Matrix
    $m.Rotate([float]$angles[$n])
    $leaf.Transform($m)
    $g.FillPath((New-Object System.Drawing.SolidBrush (New-Color $fills[$n])), $leaf)
  }
  $g.FillEllipse((New-Object System.Drawing.SolidBrush (New-Color '#4f9a73')), [float]-3.2, [float]-3.2, [float]6.4, [float]6.4)

  $g.Dispose()
  return $bmp
}

$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = @()
foreach ($sz in $sizes) {
  $bmp = Draw-Clover $sz
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  if ($sz -eq 256) { $bmp.Save((Join-Path $OutDir 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png) }
  $bmp.Dispose()
  $pngs += , $ms.ToArray()
}

# ICO 묶기(각 크기를 PNG 로 담는다 — Vista 이후 표준)
$out = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($out)
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $sz = $sizes[$i]; $data = $pngs[$i]
  $dim = if ($sz -ge 256) { 0 } else { $sz }
  $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$data.Length); $bw.Write([UInt32]$offset)
  $offset += $data.Length
}
foreach ($data in $pngs) { $bw.Write($data) }
$bw.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $OutDir 'icon.ico'), $out.ToArray())
"아이콘: $(Join-Path $OutDir 'icon.ico') ($($sizes -join ','))"
