param(
    [string]$Version = $(if ($env:BROGRAMMER_VERSION) { $env:BROGRAMMER_VERSION } else { "latest" }),
    [string]$InstallDir = $(if ($env:BROGRAMMER_INSTALL_DIR) { $env:BROGRAMMER_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "brogrammer\bin" }),
    [string]$BaseUrl = $env:BROGRAMMER_BASE_URL,
    [ValidateSet("Private", "Public", "Private,Public")]
    [string]$FirewallProfile = $(if ($env:BROGRAMMER_FIREWALL_PROFILE) { $env:BROGRAMMER_FIREWALL_PROFILE } else { "Private" }),
    [switch]$SkipPathUpdate,
    [switch]$SkipFirewall
)

$ErrorActionPreference = "Stop"

if (-not $SkipPathUpdate -and $env:BROGRAMMER_SKIP_PATH_UPDATE -eq "1") {
    $SkipPathUpdate = $true
}
if (-not $SkipFirewall -and $env:BROGRAMMER_SKIP_FIREWALL -eq "1") {
    $SkipFirewall = $true
}

$arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
if ($arch -ne "AMD64") {
    throw "Unsupported Windows architecture '$arch'. Install via Python instead: pipx install brogrammer"
}

$repo = "JohnLloydCanoy/brogrammer"
$assetName = "brogrammer-windows-amd64.exe"

if (-not $BaseUrl) {
    if (-not $Version -or $Version -eq "latest") {
        $BaseUrl = "https://github.com/$repo/releases/latest/download"
    } else {
        $BaseUrl = "https://github.com/$repo/releases/download/$Version"
    }
}
$BaseUrl = $BaseUrl.TrimEnd("/")

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
    # PowerShell Core on modern runtimes uses OS TLS defaults.
    Write-Verbose "Skipped explicit TLS 1.2 configuration: $_"
}

$tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("brogrammer-install-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null

try {
    $binUrl = "$BaseUrl/$assetName"
    $sumsUrl = "$BaseUrl/SHA256SUMS.txt"
    $tmpBin = Join-Path $tmpDir $assetName
    $tmpSums = Join-Path $tmpDir "SHA256SUMS.txt"

    Write-Host "Downloading $assetName..."
    Invoke-WebRequest -Uri $binUrl -OutFile $tmpBin -UseBasicParsing
    Invoke-WebRequest -Uri $sumsUrl -OutFile $tmpSums -UseBasicParsing

    $expectedHash = $null
    foreach ($line in Get-Content -Path $tmpSums) {
        if ($line -match '^\s*([0-9a-fA-F]{64})\s+\*?(.+?)\s*$') {
            if ($Matches[2] -eq $assetName) {
                $expectedHash = $Matches[1].ToLowerInvariant()
                break
            }
        }
    }
    if (-not $expectedHash) {
        throw "SHA256SUMS.txt does not contain an entry for '$assetName'."
    }

    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    try {
        $stream = [System.IO.File]::OpenRead($tmpBin)
        try {
            $hashBytes = $sha256.ComputeHash($stream)
        } finally {
            $stream.Dispose()
        }
    } finally {
        $sha256.Dispose()
    }
    $actualHash = ([System.BitConverter]::ToString($hashBytes) -replace "-", "").ToLowerInvariant()
    if ($actualHash -ne $expectedHash) {
        throw "Checksum mismatch for $assetName (expected $expectedHash, got $actualHash)."
    }
    Write-Host "Verified SHA-256 checksum."

    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
    $targetPath = Join-Path $InstallDir "brogrammer.exe"
    Move-Item -Path $tmpBin -Destination $targetPath -Force

    if (-not $SkipPathUpdate) {
        $normalizedTarget = $InstallDir.Trim().TrimEnd("\")
        $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
        $entries = @()
        if ($userPath) {
            $entries = $userPath -split ";" | Where-Object { $_.Trim() -ne "" }
        }
        $alreadyInUserPath = $false
        foreach ($entry in $entries) {
            if ($entry.Trim().TrimEnd("\").Equals($normalizedTarget, [System.StringComparison]::OrdinalIgnoreCase)) {
                $alreadyInUserPath = $true
                break
            }
        }
        if (-not $alreadyInUserPath) {
            $newUserPath = if ($entries.Count -gt 0) { ($entries + $normalizedTarget) -join ";" } else { $normalizedTarget }
            [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
            Write-Host "Added '$normalizedTarget' to your user PATH."
        }

        $sessionEntries = ($env:Path -split ";") | Where-Object { $_.Trim() -ne "" }
        $alreadyInSession = $false
        foreach ($entry in $sessionEntries) {
            if ($entry.Trim().TrimEnd("\").Equals($normalizedTarget, [System.StringComparison]::OrdinalIgnoreCase)) {
                $alreadyInSession = $true
                break
            }
        }
        if (-not $alreadyInSession) {
            $env:Path = "$normalizedTarget;$env:Path"
        }
    }

    if (-not $SkipFirewall -and [Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
        $hasTcpRule = $false
        $hasUdpRule = $false
        try {
            $null = netsh advfirewall firewall show rule name="Brogrammer LAN" 2>$null
            if ($LASTEXITCODE -eq 0) {
                $hasTcpRule = $true
            }
            $null = netsh advfirewall firewall show rule name="Brogrammer LAN Discovery" 2>$null
            if ($LASTEXITCODE -eq 0) {
                $hasUdpRule = $true
            }
        } catch {
            $hasTcpRule = $false
            $hasUdpRule = $false
        }

        if (-not ($hasTcpRule -and $hasUdpRule)) {
            $reply = Read-Host "Allow Brogrammer through Windows Firewall for LAN pairing? [Y/n]"
            if ([string]::IsNullOrWhiteSpace($reply) -or $reply.Trim() -match '^(y|yes)$') {
                $escapedTarget = $targetPath.Replace("'", "''")
                $fwCmd = "Remove-NetFirewallRule -DisplayName 'Brogrammer LAN' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName 'Brogrammer LAN' -Direction Inbound -Protocol TCP -LocalPort 8765 -Program '$escapedTarget' -Profile $FirewallProfile -Action Allow; Remove-NetFirewallRule -DisplayName 'Brogrammer LAN Discovery' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName 'Brogrammer LAN Discovery' -Direction Inbound -Protocol UDP -LocalPort 48765 -Program '$escapedTarget' -Profile $FirewallProfile -Action Allow"
                $encodedFw = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($fwCmd))
                try {
                    $proc = Start-Process -FilePath "powershell.exe" -Verb RunAs -Wait -PassThru -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $encodedFw)
                    if ($proc.ExitCode -eq 0) {
                        Write-Host "Added Windows Firewall rules 'Brogrammer LAN' (TCP 8765) and 'Brogrammer LAN Discovery' (UDP 48765) on $FirewallProfile networks."
                    } else {
                        Write-Warning "Windows Firewall setup returned exit code $($proc.ExitCode). Run 'brogrammer allow-firewall' later if needed."
                    }
                } catch {
                    Write-Warning "Skipped Windows Firewall rule ($($_.Exception.Message)). Run 'brogrammer allow-firewall' later if needed."
                }
            } else {
                Write-Host "Skipped Windows Firewall setup. Run 'brogrammer allow-firewall' later if your phone cannot connect."
            }
        }
    }

    Write-Host "Installed Brogrammer to $targetPath"
    Write-Host "Run 'brogrammer --help' (open a new terminal if PATH was just updated)."
} finally {
    if (Test-Path $tmpDir) {
        Remove-Item -Path $tmpDir -Recurse -Force
    }
}
