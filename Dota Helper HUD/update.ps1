# Dota Helper HUD: обновление мода с GitHub.
# Запускается двойным щелчком по «Обновить мод.bat» в папке мода (Minify\mods\Dota Helper HUD).
#
# Что делает:
#  1. Сверяет свою версию (version.txt) с версией на GitHub.
#  2. Если там новее, скачивает архив репозитория и проверяет, что в нём целый мод.
#  3. Копирует текущую папку мода в резервную копию (%LOCALAPPDATA%\DotaHelperHUD\backup,
#     хранятся три последние). Внутрь Minify\mods копию не кладёт: Minify принял бы её за второй мод.
#  4. Заменяет файлы мода новыми. Если что-то пошло не так, возвращает старые из копии.
#  5. Предлагает открыть Minify, чтобы нажать «Пропатчить».
# Перед этим удаляет остатки неудачной сборки Minify (vpk_build и dota_addons\minify):
# сам Minify чистит их только после успешного патча.
# Настройки мода не трогает: Minify хранит их у себя (config\minify_config.json),
# а меню мода в игре хранит свои в Dota.
# Скрипт ходит только на github.com (codeload и raw.githubusercontent.com) и меняет только
# свою папку мода. Права администратора не нужны.

param(
  [string]$Repo = 'Astaral-graf/dota2',
  [string]$Branch = 'main',
  [string]$ModDir = $PSScriptRoot,
  [string]$ZipFile = '',   # взять архив с диска вместо GitHub (для проверки)
  [switch]$Force,          # поставить заново, даже если версия та же
  [switch]$Yes,            # на вопросы отвечать «да»
  [switch]$NoPause,        # не ждать Enter в конце и не открывать Minify
  [string]$BackupRoot = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # без этого Invoke-WebRequest в PowerShell 5 качает в разы медленнее
$RepoModFolder = 'Dota Helper HUD'
$MainScript = 'files_uncompiled/panorama/scripts/dota_helper.js'
$script:changed = $false

function Say([string]$text, [string]$color = 'Gray') { Write-Host $text -ForegroundColor $color }

function Ask([string]$question, [bool]$default) {
  if ($Yes) { return $true }
  if ($NoPause) { return $default }
  $hint = '(y/N)'
  if ($default) { $hint = '(Y/n)' }
  $a = Read-Host "$question $hint"
  if ([string]::IsNullOrWhiteSpace($a)) { return $default }
  return $a.Trim().ToLower() -in @('y', 'yes', 'д', 'да', 'l')   # l: «д» в английской раскладке
}

function Done([int]$code) {
  if ($script:work -and (Test-Path -LiteralPath $script:work)) {
    Remove-Item -LiteralPath $script:work -Recurse -Force -ErrorAction SilentlyContinue
  }
  if (-not $NoPause) { [void](Read-Host 'Нажми Enter, чтобы закрыть окно') }
  exit $code
}

function Get-ModVersion([string]$dir) {
  $vt = Join-Path $dir 'version.txt'
  if (Test-Path -LiteralPath $vt) {
    $m = [regex]::Match([IO.File]::ReadAllText($vt), '\d+\.\d+(\.\d+)?')
    if ($m.Success) { return $m.Value }
  }
  $js = Join-Path $dir $MainScript
  if (Test-Path -LiteralPath $js) {
    $m = [regex]::Match([IO.File]::ReadAllText($js), 'DH_VERSION\s*=\s*"([^"]+)"')
    if ($m.Success) { return $m.Groups[1].Value }
  }
  return '0'
}

function Compare-Ver([string]$a, [string]$b) {
  $x = $a.Split('.'); $y = $b.Split('.')
  for ($i = 0; $i -lt [Math]::Max($x.Count, $y.Count); $i++) {
    $p = 0; $q = 0
    if ($i -lt $x.Count) { [void][int]::TryParse($x[$i], [ref]$p) }
    if ($i -lt $y.Count) { [void][int]::TryParse($y[$i], [ref]$q) }
    if ($p -ne $q) { if ($p -gt $q) { return 1 } else { return -1 } }
  }
  return 0
}

function Test-ModDir([string]$dir) {
  return (Test-Path -LiteralPath (Join-Path $dir 'manifest.json')) -and
         (Test-Path -LiteralPath (Join-Path $dir 'xml.json')) -and
         (Test-Path -LiteralPath (Join-Path $dir $MainScript))
}

function Copy-Contents([string]$from, [string]$to) {
  Get-ChildItem -LiteralPath $from -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $to -Recurse -Force
  }
}

function Clear-Dir([string]$dir) {
  Get-ChildItem -LiteralPath $dir -Force | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force }
}

function Count-Files([string]$dir) {
  return @(Get-ChildItem -LiteralPath $dir -Recurse -Force -File).Count
}

# Остатки сборки Minify. Эти временные папки Minify удаляет сам, но только после успешного
# патча. Если патч упал, в них остаются файлы, и они попадают в каждую следующую сборку:
# так старый hud_reborn.xml ронял патч даже с выключенной галочкой и выключенным модом.
# Удаляем только эти папки; сам компилятор (config\rescomproot\game\bin) не трогаем.
function Clear-MinifyLeftovers([string]$minifyRoot) {
  $paths = @(
    (Join-Path $minifyRoot 'vpk_build'),
    (Join-Path $minifyRoot 'vpk_replace'),
    (Join-Path $minifyRoot 'vpk_merge'),
    (Join-Path $minifyRoot 'config/rescomproot/content/dota_addons/minify'),
    (Join-Path $minifyRoot 'config/rescomproot/game/dota_addons/minify')
  )
  $pf = ${env:ProgramFiles(x86)}
  if ($pf) {
    $dota = Join-Path $pf 'Steam/steamapps/common/dota 2 beta'
    $paths += (Join-Path $dota 'content/dota_addons/minify'), (Join-Path $dota 'game/dota_addons/minify')
  }
  $removed = 0
  foreach ($p in $paths) {
    if (-not (Test-Path -LiteralPath $p)) { continue }
    try { Remove-Item -LiteralPath $p -Recurse -Force; $removed++ }
    catch { Say "Не смог удалить $p (закрой Minify и запусти ещё раз)" 'Yellow' }
  }
  if ($removed) { Say "Убрал остатки прошлой сборки Minify (папок: $removed). Следующий патч соберётся с чистого листа." 'Green' }
}

# Папка Minify: первая папка выше мода, в которой есть mods и config.
# Ищем вверх, а не берём «папку над mods»: .bat могли запустить из копии репозитория,
# распакованной прямо в mods (mods\dota2-main\Dota Helper HUD).
function Find-MinifyRoot([string]$dir) {
  $d = Split-Path -Parent $dir
  while ($d) {
    if ((Test-Path -LiteralPath (Join-Path $d 'mods')) -and (Test-Path -LiteralPath (Join-Path $d 'config'))) { return $d }
    $up = Split-Path -Parent $d
    if (-not $up -or $up -eq $d) { break }
    $d = $up
  }
  return $null
}

# GitHub отдаёт файлы только по TLS 1.2+, а старый PowerShell 5 по умолчанию его не включает
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { }

$script:work = $null
$backup = $null
try {
  Say ''
  Say '  Dota Helper HUD: обновление' 'Cyan'
  Say '  ---------------------------' 'Cyan'

  $ModDir = [IO.Path]::GetFullPath($ModDir)
  if (-not (Test-ModDir $ModDir)) {
    Say "Папка $ModDir не похожа на папку мода." 'Red'
    Say 'Файл «Обновить мод.bat» должен лежать в Minify\mods\Dota Helper HUD рядом с manifest.json.' 'Yellow'
    Done 2
  }
  $minifyRoot = Find-MinifyRoot $ModDir
  if ($minifyRoot) {
    $modsDir = [IO.Path]::GetFullPath((Join-Path $minifyRoot 'mods'))
    $holder = Split-Path -Parent $ModDir
    if ($holder.TrimEnd('\', '/') -ne $modsDir.TrimEnd('\', '/')) {
      # запустили из копии репозитория внутри mods: обновляем настоящую папку мода
      $real = Join-Path $modsDir $RepoModFolder
      Say "Этот файл лежит не в папке мода, а в копии репозитория: $holder" 'Yellow'
      Say 'Эта копия не мод: удали её из mods и сними её галочку в Minify, если она там есть.' 'Yellow'
      if (-not (Test-Path -LiteralPath $real)) { [void](New-Item -ItemType Directory -Path $real) }
      $ModDir = $real
    }
    Clear-MinifyLeftovers $minifyRoot
  }
  $local = Get-ModVersion $ModDir
  Say "Папка мода: $ModDir"
  Say "Твоя версия: v$local"

  # 1. Номер версии на GitHub: маленький файл, чтобы не качать архив зря
  $remote = $null
  if (-not $ZipFile) {
    $url = "https://raw.githubusercontent.com/$Repo/$Branch/" + [Uri]::EscapeDataString($RepoModFolder) + '/version.txt'
    try {
      $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 20 -Headers @{ 'Cache-Control' = 'no-cache' }
      $m = [regex]::Match([string]$r.Content, '\d+\.\d+(\.\d+)?')
      if ($m.Success) { $remote = $m.Value }
    } catch {
      Say 'Номер версии на GitHub узнать не удалось, скачаю архив и посмотрю в нём.' 'DarkYellow'
    }
    if ($remote) {
      Say "На GitHub: v$remote"
      $cmp = Compare-Ver $remote $local
      if ($cmp -le 0 -and -not $Force) {
        if ($cmp -lt 0) { Say 'У тебя версия новее, чем на GitHub.' 'Green' } else { Say 'У тебя уже последняя версия.' 'Green' }
        if (-not (Ask 'Поставить версию с GitHub заново?' $false)) { Done 0 }
        $Force = $true
      }
    }
  }

  # 2. Архив
  $script:work = Join-Path ([IO.Path]::GetTempPath()) ('DotaHelperUpdate-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  [void](New-Item -ItemType Directory -Path $script:work)
  $zip = Join-Path $script:work 'update.zip'
  if ($ZipFile) {
    Copy-Item -LiteralPath $ZipFile -Destination $zip
  } else {
    $zipUrl = "https://codeload.github.com/$Repo/zip/refs/heads/$Branch"
    Say 'Скачиваю…'
    Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing -TimeoutSec 120
  }
  $size = (Get-Item -LiteralPath $zip).Length
  Say ('Архив: {0:N0} КБ' -f ($size / 1KB))

  $x = Join-Path $script:work 'x'
  try { Expand-Archive -LiteralPath $zip -DestinationPath $x -Force }
  catch { throw 'Архив повреждён или скачался не до конца. Попробуй ещё раз.' }
  $found = Get-ChildItem -LiteralPath $x -Recurse -Filter 'manifest.json' -File |
    Where-Object { Test-ModDir $_.DirectoryName } |
    Sort-Object { $_.FullName.Length } | Select-Object -First 1
  if (-not $found) { throw 'В архиве нет мода (не нашёл manifest.json и dota_helper.js).' }
  $new = $found.DirectoryName
  [void](Get-Content -LiteralPath (Join-Path $new 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json)
  [void](Get-Content -LiteralPath (Join-Path $new 'xml.json') -Raw -Encoding UTF8 | ConvertFrom-Json)
  $newVer = Get-ModVersion $new
  Say "В архиве: v$newVer"
  $cmp = Compare-Ver $newVer $local
  if ($cmp -le 0 -and -not $Force) {
    if ($cmp -lt 0) { Say "В архиве версия старее твоей, ничего не меняю." 'Yellow'; Done 0 }
    Say 'У тебя уже эта версия.' 'Green'
    if (-not (Ask 'Поставить заново?' $false)) { Done 0 }
  }

  # 3. Резервная копия: вне папки mods
  if (-not $BackupRoot) {
    $base = $env:LOCALAPPDATA
    if (-not $base) { $base = [IO.Path]::GetTempPath() }
    $BackupRoot = Join-Path $base 'DotaHelperHUD\backup'
  }
  if (-not (Test-Path -LiteralPath $BackupRoot)) { [void](New-Item -ItemType Directory -Path $BackupRoot -Force) }
  $backup = Join-Path $BackupRoot ('v' + $local + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  [void](New-Item -ItemType Directory -Path $backup -Force)
  Copy-Contents $ModDir $backup
  if ((Count-Files $backup) -ne (Count-Files $ModDir)) { throw 'Резервная копия получилась неполной, ничего не меняю.' }
  Say "Копия старой версии: $backup"

  # 4. Замена файлов. Папку не удаляем (её может держать открытой Проводник), меняем содержимое.
  try {
    $script:changed = $true
    Clear-Dir $ModDir
    Copy-Contents $new $ModDir
    if (-not (Test-ModDir $ModDir) -or (Count-Files $ModDir) -ne (Count-Files $new)) {
      throw 'файлы скопировались не все'
    }
  } catch {
    Say "Не получилось заменить файлы: $($_.Exception.Message)" 'Red'
    Say 'Возвращаю старую версию из копии…' 'Yellow'
    Clear-Dir $ModDir
    Copy-Contents $backup $ModDir
    if (Test-ModDir $ModDir) { Say 'Старая версия на месте, мод работает как раньше.' 'Yellow' }
    else { Say "Верни файлы вручную из $backup" 'Red' }
    throw 'обновление отменено'
  }

  # Старые копии: оставляем три последние
  Get-ChildItem -LiteralPath $BackupRoot -Directory | Sort-Object LastWriteTime -Descending |
    Select-Object -Skip 3 | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }

  $installed = Get-ModVersion $ModDir
  Say ''
  Say "Готово: v$local -> v$installed" 'Green'

  # Что нового: первый блок из notes.md (его же Minify показывает в описании мода)
  $notes = Join-Path $ModDir 'notes.md'
  if (Test-Path -LiteralPath $notes) {
    $lines = @(Get-Content -LiteralPath $notes -Encoding UTF8 | Where-Object { $_ -match '^\s*[-*]\s' } | Select-Object -First 6)
    if ($lines.Count) { Say ''; Say 'Что умеет мод:' 'Cyan'; $lines | ForEach-Object { Say ('  ' + $_.Trim()) } }
  }

  # 5. Патч в Minify
  Say ''
  Say 'Осталось пропатчить: в Minify нажми «Пропатчить» (Dota при этом должна быть закрыта).' 'Yellow'
  if (Get-Process -Name 'dota2' -ErrorAction SilentlyContinue) { Say 'Dota сейчас запущена: закрой её перед патчем.' 'Yellow' }
  if (Get-Process -Name 'Minify' -ErrorAction SilentlyContinue) {
    Say 'Minify уже открыт: нажми в нём «Пропатчить».' 'Yellow'
  } elseif ($minifyRoot -and -not $NoPause) {
    $exe = Join-Path $minifyRoot 'Minify.exe'
    if ((Test-Path -LiteralPath $exe) -and (Ask 'Открыть Minify?' $true)) { Start-Process -FilePath $exe -WorkingDirectory $minifyRoot }
  }
  Done 0
} catch {
  $msg = $_.Exception.Message
  if (-not $msg) { $msg = $_.ToString() }
  if (-not $msg) { $msg = $_.Exception.GetType().Name }
  Say ''
  Say "Ошибка: $msg" 'Red'
  if (-not $script:changed) { Say 'Файлы мода не тронуты.' 'Yellow' }
  Say 'Если не получается, скачай архив вручную: https://github.com/Astaral-graf/dota2 (Code -> Download ZIP).' 'Yellow'
  Done 1
}
