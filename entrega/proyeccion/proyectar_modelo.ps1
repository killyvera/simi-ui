# Project the model render over a reference image (e.g. a style pass made in ChatGPT) to see what to adjust.
# The model is scaled to the reference width and drawn with transparency, so differences in the
# mouth, brows, eyes, mustache and head outline show up on top of the reference.
#
# Example:
#   powershell -ExecutionPolicy Bypass -File proyectar_modelo.ps1 -Referencia ref\feliz.png -Modelo renders\expresiones_base\feliz.png -Salida renders\proyeccion\feliz.png -Opacidad 0.5
param(
    [Parameter(Mandatory = $true)][string]$Referencia,
    [Parameter(Mandatory = $true)][string]$Modelo,
    [Parameter(Mandatory = $true)][string]$Salida,
    [double]$Opacidad = 0.5,
    [double]$Escala = 1.0,
    [int]$DesplazarX = 0,
    [int]$DesplazarY = 0
)
Add-Type -AssemblyName System.Drawing

$ref = [System.Drawing.Image]::FromFile((Resolve-Path $Referencia).Path)
$mod = [System.Drawing.Image]::FromFile((Resolve-Path $Modelo).Path)
$bmp = New-Object System.Drawing.Bitmap $ref.Width, $ref.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($ref, 0, 0, $ref.Width, $ref.Height)

# model: same width as the reference (times Escala), centred, then moved by the offsets
$w = [int][Math]::Round($ref.Width * $Escala)
$h = [int][Math]::Round($mod.Height * $w / $mod.Width)
$x = [int](($ref.Width - $w) / 2) + $DesplazarX
$y = [int](($ref.Height - $h) / 2) + $DesplazarY

$cm = New-Object System.Drawing.Imaging.ColorMatrix
$cm.Matrix00 = 1.0; $cm.Matrix11 = 1.0; $cm.Matrix22 = 1.0; $cm.Matrix33 = [single]$Opacidad; $cm.Matrix44 = 1.0
$ia = New-Object System.Drawing.Imaging.ImageAttributes
$ia.SetColorMatrix($cm)
$dest = New-Object System.Drawing.Rectangle $x, $y, $w, $h
$g.DrawImage($mod, $dest, 0, 0, $mod.Width, $mod.Height, [System.Drawing.GraphicsUnit]::Pixel, $ia)

$dir = Split-Path -Parent $Salida
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$bmp.Save($Salida, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $ref.Dispose(); $mod.Dispose()
Write-Output "proyeccion guardada: $Salida"
