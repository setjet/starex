<#
.SYNOPSIS
  Writes and signs policy.json, which tells every copy of Starex which versions must update.

.DESCRIPTION
  Starex downloads policy.json and policy.json.sig from the main branch at start and every few
  hours. A blocked version shows a popup that cannot be closed until the user updates, and it
  cannot start games. The file is signed with the same private key as Starex's updates, and
  Starex ignores it unless the signature is genuine.

  After running this, commit policy.json and policy.json.sig and push them to main.

.EXAMPLE
  ./scripts/version-policy.ps1 -Minimum 0.2.3 -Message "Older versions can lose save backups. Please update."
  Every version older than 0.2.3 must update.

.EXAMPLE
  ./scripts/version-policy.ps1 -Block 0.2.5 -Message "0.2.5 can crash on start. Please update."
  Only 0.2.5 must update. Repeat -Block for several: -Block 0.2.5,0.2.6

.EXAMPLE
  ./scripts/version-policy.ps1 -Clear
  Lifts every block.
#>
param(
  [string]$Minimum = "",
  [string[]]$Block = @(),
  [string]$Message = "",
  [switch]$Clear,
  [string]$Key = "$env:USERPROFILE\.tauri\starex.key",
  # Where to write the files: the repository root unless testing.
  [string]$Out = ""
)

$ErrorActionPreference = "Stop"
$root = if ($Out) { $Out } else { Split-Path -Parent $PSScriptRoot }
$file = Join-Path $root "policy.json"

if (-not (Test-Path $Key)) { throw "The signing key was not found at $Key." }
if ($Clear) { $Minimum = ""; $Block = @(); $Message = "" }
foreach ($v in @($Minimum) + $Block) {
  if ($v -and $v -notmatch '^\d+\.\d+\.\d+$') { throw "'$v' is not a version like 0.2.3." }
}

# The serial only ever rises, so Starex never accepts an older policy in place of a newer one.
$serial = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
if (Test-Path $file) {
  $old = Get-Content $file -Raw | ConvertFrom-Json
  if ($old.serial -ge $serial) { $serial = [int64]$old.serial + 1 }
}

$minimumJson = if ($Minimum) { "`"$Minimum`"" } else { "null" }
$blockedJson = (@($Block | Where-Object { $_ }) | ForEach-Object { "`"$_`"" }) -join ", "
$messageJson = ConvertTo-Json $Message
$json = @(
  "{"
  "  `"serial`": $serial,"
  "  `"minimumVersion`": $minimumJson,"
  "  `"blocked`": [$blockedJson],"
  "  `"message`": $messageJson"
  "}"
) -join "`n"
[IO.File]::WriteAllText($file, "$json`n", (New-Object Text.UTF8Encoding $false))

# The key has no password; an empty one is passed as --password= (PowerShell drops "" arguments).
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  & bun tauri signer sign --private-key-path $Key --password= $file | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Signing failed." }
} finally {
  Pop-Location
}
if (-not (Test-Path "$file.sig")) { throw "The signature was not written." }

Write-Host "Wrote and signed $file"
Write-Host ($json)
Write-Host "Now commit policy.json and policy.json.sig and push them to main."
