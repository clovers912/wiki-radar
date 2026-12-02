# 레이더 전용 아이콘(assets/icon.ico · icon.png)을 그린다 — 관제 스코프: 어두운 바탕 · 청록 동심원 · 훑는 빛 · 호박색 점 하나
# 다시 그릴 때: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-icon.ps1 -OutDir assets
param([Parameter(Mandatory = $true)][string]$OutDir)

Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

function New-Color([string]$hex, [int]$alpha = 255) {
  $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
  return [System.Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
}

function Draw-Radar([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $s = [double]$size

  # 둥근 네모 바탕
  $r = $s * 0.22
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $w = $s - 1
  $path.AddArc(0, 0, $r * 2, $r * 2, 180, 90)
  $path.AddArc($w - $r * 2, 0, $r * 2, $r * 2, 270, 90)
  $path.AddArc($w - $r * 2, $w - $r * 2, $r * 2, $r * 2, 0, 90)
  $path.AddArc(0, $w - $r * 2, $r * 2, $r * 2, 90, 90)
  $path.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush (New-Color '#14202b')), $path)
  $g.DrawPath((New-Object System.Drawing.Pen((New-Color '#3a5068'), [float]([Math]::Max(1, $s / 64)))), $path)

  $cx = $s / 2; $cy = $s / 2
  $R = $s * 0.38

  # 훑는 빛(부채꼴) — 위에서 시계 방향 70도
  $sweep = New-Object System.Drawing.Drawing2D.GraphicsPath
  $sweep.AddPie([float]($cx - $R), [float]($cy - $R), [float]($R * 2), [float]($R * 2), -90, 70)
  $g.FillPath((New-Object System.Drawing.SolidBrush (New-Color '#5cc8dc' 70)), $sweep)

  # 동심원 — 작은 크기는 두 개만
  $penW = [float]([Math]::Max(1, $s / 28))
  $ring = New-Object System.Drawing.Pen((New-Color '#5cc8dc'), $penW)
  $rings = if ($size -le 24) { @(1.0, 0.5) } else { @(1.0, 0.66, 0.33) }
  foreach ($k in $rings) {
    $rr = $R * $k
    $g.DrawEllipse($ring, [float]($cx - $rr), [float]($cy - $rr), [float]($rr * 2), [float]($rr * 2))
  }
  # 훑는 선
  $line = New-Object System.Drawing.Pen((New-Color '#5cc8dc'), [float]($penW * 1.2))
  $a = (-20) * [Math]::PI / 180
  $g.DrawLine($line, [float]$cx, [float]$cy, [float]($cx + $R * [Math]::Cos($a)), [float]($cy + $R * [Math]::Sin($a)))

  # 호박색 점(오늘 할 일) — 빛 안쪽
  $dr = [Math]::Max(1.5, $s * 0.07)
  $da = (-55) * [Math]::PI / 180
  $dx = $cx + $R * 0.62 * [Math]::Cos($da); $dy = $cy + $R * 0.62 * [Math]::Sin($da)
  $g.FillEllipse((New-Object System.Drawing.SolidBrush (New-Color '#f2b04a')), [float]($dx - $dr), [float]($dy - $dr), [float]($dr * 2), [float]($dr * 2))

  $g.Dispose()
  return $bmp
}

$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = @()
foreach ($sz in $sizes) {
  $bmp = Draw-Radar $sz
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
