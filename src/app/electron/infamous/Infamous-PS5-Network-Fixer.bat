@echo off
setlocal EnableExtensions
title InfamousGTA6 Editor - PS5 Network ^& Firewall Fixer

:: ============================================================================
:: InfamousGTA6 Editor - Windows PS5 Network & Firewall Fixer
:: Args (optional, passed automatically when launched from Help & Support):
::   %1 = PS5 IPv4 address
::   %2 = InfamousGTA6 Editor.exe path
::   %3 = Bundled python.exe path
:: ============================================================================

set "INF_SELF=%~f0"
set "INF_PS5_IP=%~1"
set "INF_APP_EXE=%~2"
set "INF_PY_EXE=%~3"
set "INF_BAT_DIR=%~dp0"

:: 1. Self-elevate once via Windows UAC if not already running as Administrator
::    Uses cmd.exe /d /c ""bat" "ip" "app" "py"" so spaces in paths never break cmd.exe quote stripping.
net session >nul 2>&1
if errorlevel 1 (
    echo Requesting Windows Administrator permission...
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$q=[char]34; $a='/d /c '+$q+$q+$env:INF_SELF+$q+' '+$q+$env:INF_PS5_IP+$q+' '+$q+$env:INF_APP_EXE+$q+' '+$q+$env:INF_PY_EXE+$q+$q; Start-Process -FilePath 'cmd.exe' -ArgumentList $a -Verb RunAs"
    if errorlevel 1 (
        echo.
        echo Could not elevate to Administrator. Right-click this .bat file and choose "Run as administrator".
        pause
        exit /b 1
    )
    exit /b 0
)

:: Run the embedded PowerShell script (everything after the marker line below)
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $src = [System.IO.File]::ReadAllText($env:INF_SELF); $m = '###_PS_' + 'START_###'; $idx = $src.LastIndexOf($m); if ($idx -lt 0) { throw 'Internal script marker missing.' }; $code = $src.Substring($idx + $m.Length); & ([scriptblock]::Create($code)) } catch { Write-Host ('[FAIL] ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }"
set "INF_EXIT=%errorlevel%"
echo.
pause
exit /b %INF_EXIT%

###_PS_START_###
$ErrorActionPreference = 'Continue'
$Host.UI.RawUI.WindowTitle = 'InfamousGTA6 Editor - PS5 Network & Firewall Fixer'

function Write-Banner {
    Clear-Host
    Write-Host '======================================================================' -ForegroundColor DarkRed
    Write-Host '   INFAMOUS GTA6 EDITOR  |  PS5 NETWORK & FIREWALL FIXER (WINDOWS)    ' -ForegroundColor Red
    Write-Host '======================================================================' -ForegroundColor DarkRed
    Write-Host ''
}

function Step($n, $title) {
    Write-Host ("[{0}/6] {1}" -f $n, $title) -ForegroundColor Cyan
}
function Ok($msg)   { Write-Host ("  [OK]   {0}" -f $msg) -ForegroundColor Green }
function Warn($msg) { Write-Host ("  [WARN] {0}" -f $msg) -ForegroundColor Yellow }
function Fail($msg) { Write-Host ("  [FAIL] {0}" -f $msg) -ForegroundColor Red }
function Info($msg) { Write-Host ("  [INFO] {0}" -f $msg) -ForegroundColor Gray }

Write-Banner
Ok 'Running with Windows Administrator privileges.'
Write-Host ''

# ----------------------------------------------------------------------------
# STEP 2: Find the active internet connection & warn on VPN / virtual adapters
# ----------------------------------------------------------------------------
Step 2 'Finding your active network connection...'

$route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.NextHop -ne '0.0.0.0' } |
    Sort-Object { $_.RouteMetric + $_.InterfaceMetric } |
    Select-Object -First 1

if (-not $route) {
    Fail 'No active IPv4 internet route was found. Connect your PC to your home router first.'
    exit 1
}

$ifIndex = $route.InterfaceIndex
$adapter = Get-NetAdapter -InterfaceIndex $ifIndex -ErrorAction SilentlyContinue
$ipCfg   = Get-NetIPAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -ne '127.0.0.1' } |
    Select-Object -First 1

if (-not $adapter) {
    Fail "Could not inspect network adapter (InterfaceIndex $ifIndex)."
    exit 1
}

$pcIp = if ($ipCfg) { $ipCfg.IPAddress } else { 'Unknown' }
$prefixLen = if ($ipCfg) { [int]$ipCfg.PrefixLength } else { 24 }
Ok ("Active adapter: {0} ({1})" -f $adapter.Name, $adapter.InterfaceDescription)
Info ("PC IPv4: {0}/{1}  |  Gateway: {2}" -f $pcIp, $prefixLen, $route.NextHop)

$vpnPattern = 'VPN|TAP|TUN|WireGuard|Nord|ExpressVPN|Mullvad|Proton|Tailscale|ZeroTier|Hyper-V|VMware|VirtualBox|vEthernet|Loopback|Hamachi|Radmin|OpenVPN|AnyConnect|Fortinet|WARP|Wintun'
if ($adapter.Name -match $vpnPattern -or $adapter.InterfaceDescription -match $vpnPattern -or $adapter.Virtual -eq $true) {
    Warn 'This active connection looks like a VPN or virtual adapter!'
    Warn 'PS5 Data Transfer only works on your direct home LAN/Wi-Fi. Disconnect your VPN before transferring.'
}
Write-Host ''

# ----------------------------------------------------------------------------
# STEP 3: Check network profile is Private (ask before switching Public; skip Domain)
# ----------------------------------------------------------------------------
Step 3 'Checking Windows network profile (Private vs Public)...'

$profile = Get-NetConnectionProfile -InterfaceIndex $ifIndex -ErrorAction SilentlyContinue
if (-not $profile) {
    Warn 'Could not read the Windows network profile for this adapter.'
} elseif ($profile.NetworkCategory -eq 'DomainAuthenticated') {
    Info ("Network '{0}' is a work/domain network. Leaving the profile setting unchanged." -f $profile.Name)
} elseif ($profile.NetworkCategory -eq 'Private') {
    Ok ("Network '{0}' is already set to Private." -f $profile.Name)
} else {
    Warn ("Network '{0}' is currently set to PUBLIC." -f $profile.Name)
    Write-Host '  Windows blocks PS5 local discovery and transfer ports on Public networks.' -ForegroundColor Yellow
    Write-Host '  IMPORTANT: Only switch to Private if this is your trusted HOME network.' -ForegroundColor Yellow
    Write-Host '  Do NOT switch cafe, hotel, airport, or school Wi-Fi to Private.' -ForegroundColor Yellow
    $ans = Read-Host '  Switch this network to Private now? [Y/N]'
    if ($ans -match '^(y|yes)$') {
        try {
            Set-NetConnectionProfile -InterfaceIndex $ifIndex -NetworkCategory Private -ErrorAction Stop
            Ok ("Switched '{0}' to Private." -f $profile.Name)
        } catch {
            Fail ("Could not switch network profile: {0}" -f $_.Exception.Message)
        }
    } else {
        Warn 'Kept network profile as Public. Local PS5 transfers may be blocked until on a Private home network.'
    }
}
Write-Host ''

# ----------------------------------------------------------------------------
# STEP 4: Add scoped Windows Firewall rules (Private + LocalSubnet ONLY)
#         + Check mpssvc, remove stale Block rules for our EXE/Python, check port conflicts
# ----------------------------------------------------------------------------
Step 4 'Configuring Windows Firewall rules (Private home network only)...'

$fwSvc = Get-Service -Name 'mpssvc' -ErrorAction SilentlyContinue
if (-not $fwSvc -or $fwSvc.Status -ne 'Running') {
    Warn 'Windows Defender Firewall service (mpssvc) is not running. Attempting to start it...'
    try {
        Start-Service -Name 'mpssvc' -ErrorAction Stop
        Ok 'Started Windows Defender Firewall service (mpssvc).'
    } catch {
        Warn ("Could not start mpssvc ({0}). Firewall rule changes may not apply." -f $_.Exception.Message)
    }
}

$rulePrefix = 'InfamousGTA6 Editor - '
Get-NetFirewallRule -DisplayName "$rulePrefix*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue

function Add-ScopedRule($name, $params) {
    try {
        $base = @{
            DisplayName   = "$rulePrefix$name"
            Direction     = 'Inbound'
            Action        = 'Allow'
            Profile       = 'Private'
            RemoteAddress = @('LocalSubnet', 'fe80::/10')
            Enabled       = 'True'
            ErrorAction   = 'Stop'
        }
        foreach ($k in $params.Keys) { $base[$k] = $params[$k] }
        New-NetFirewallRule @base | Out-Null
        Ok ("Added rule: {0}" -f $name)
    } catch {
        Fail ("Failed to add rule '{0}': {1}" -f $name, $_.Exception.Message)
    }
}

function Remove-StaleBlockRules($exePath, $label) {
    if (-not $exePath) { return }
    try {
        $norm = $exePath.ToLowerInvariant()
        $filters = Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue |
            Where-Object { $_.Program -and $_.Program.ToLowerInvariant() -eq $norm }
        $removed = 0
        foreach ($flt in $filters) {
            $rules = Get-NetFirewallRule -AssociatedNetFirewallApplicationFilter $flt -ErrorAction SilentlyContinue |
                Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' }
            foreach ($r in $rules) {
                Remove-NetFirewallRule -Name $r.Name -ErrorAction SilentlyContinue
                $removed++
            }
        }
        if ($removed -gt 0) {
            Ok ("Removed {0} stale Windows Block rule(s) for {1}." -f $removed, $label)
        }
    } catch {
        Info ("Could not scan stale block rules for {0}: {1}" -f $label, $_.Exception.Message)
    }
}

Add-ScopedRule 'PS5 Transfer TCP 1004-1005'     @{ Protocol = 'TCP'; LocalPort = @('1004','1005') }
Add-ScopedRule 'PS5 Discovery UDP 1006'         @{ Protocol = 'UDP'; LocalPort = '1006' }
Add-ScopedRule 'PS5 Discovery Replies UDP 9302' @{ Protocol = 'UDP'; RemotePort = '9302' }

# Resolve InfamousGTA6 Editor.exe and bundled python.exe paths
$appExe = $env:INF_APP_EXE
$pyExe  = $env:INF_PY_EXE
$batDir = $env:INF_BAT_DIR

if (-not $appExe -or -not (Test-Path -LiteralPath $appExe)) {
    $candidates = @(
        (Join-Path $batDir 'InfamousGTA6 Editor.exe'),
        (Join-Path $batDir '..\..\..\..\InfamousGTA6 Editor.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\InfamousGTA6 Editor\InfamousGTA6 Editor.exe'),
        (Join-Path $env:ProgramFiles 'InfamousGTA6 Editor\InfamousGTA6 Editor.exe')
    )
    $appExe = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}
if ($appExe -and (Test-Path -LiteralPath $appExe)) {
    $appExe = (Resolve-Path -LiteralPath $appExe).Path
    Remove-StaleBlockRules $appExe 'InfamousGTA6 Editor.exe'
    Add-ScopedRule 'App Executable TCP 1004-1005' @{ Program = $appExe; Protocol = 'TCP'; LocalPort = @('1004','1005') }
    Add-ScopedRule 'App Executable UDP 1006' @{ Program = $appExe; Protocol = 'UDP'; LocalPort = '1006' }
    Add-ScopedRule 'App Executable UDP 9302' @{ Program = $appExe; Protocol = 'UDP'; RemotePort = '9302' }
} else {
    Warn 'InfamousGTA6 Editor.exe path was not found automatically (port rules above are still active).'
}

if (-not $pyExe -or -not (Test-Path -LiteralPath $pyExe)) {
    $pyCandidates = @()
    if ($appExe) {
        $appDir = Split-Path -Parent $appExe
        $pyCandidates += (Join-Path $appDir 'resources\python\python.exe')
    }
    $pyCandidates += (Join-Path $batDir '..\..\..\python\python.exe')
    $pyExe = $pyCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
}
if ($pyExe -and (Test-Path -LiteralPath $pyExe)) {
    $pyExe = (Resolve-Path -LiteralPath $pyExe).Path
    Remove-StaleBlockRules $pyExe 'bundled python.exe'
    Add-ScopedRule 'Python Backend TCP 1004-1005' @{ Program = $pyExe; Protocol = 'TCP'; LocalPort = @('1004','1005') }
    Add-ScopedRule 'Python Backend UDP 1006' @{ Program = $pyExe; Protocol = 'UDP'; LocalPort = '1006' }
    Add-ScopedRule 'Python Backend UDP 9302' @{ Program = $pyExe; Protocol = 'UDP'; RemotePort = '9302' }
} else {
    Warn 'Bundled python.exe was not found automatically (port rules above are still active).'
}

# Check for port conflicts on TCP 1004-1005 / UDP 1006
$conflicts = @()
foreach ($p in @(1004, 1005)) {
    $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) {
        $pname = (Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue).ProcessName
        $conflicts += ("TCP {0} (PID {1}{2})" -f $p, $c.OwningProcess, $(if ($pname) { " - $pname" } else { '' }))
    }
}
$u = Get-NetUDPEndpoint -LocalPort 1006 -ErrorAction SilentlyContinue | Select-Object -First 1
if ($u) {
    $pname = (Get-Process -Id $u.OwningProcess -ErrorAction SilentlyContinue).ProcessName
    $conflicts += ("UDP 1006 (PID {0}{1})" -f $u.OwningProcess, $(if ($pname) { " - $pname" } else { '' }))
}
if ($conflicts.Count -gt 0) {
    Warn ("Port(s) already in use: {0}" -f ($conflicts -join ', '))
    Warn 'If that is an old transfer or another tool, close it before starting a PS5 transfer.'
} else {
    Ok 'Transfer ports TCP 1004-1005 and UDP 1006 are free.'
}

# Check for third-party firewall software
try {
    $fwProducts = Get-CimInstance -Namespace 'root/SecurityCenter2' -ClassName 'FirewallProduct' -ErrorAction Stop |
        Where-Object { $_.displayName -and $_.displayName -notmatch 'Windows Defender|Microsoft Defender' }
    if ($fwProducts) {
        $names = ($fwProducts | Select-Object -ExpandProperty displayName -Unique) -join ', '
        Warn ("Third-party firewall detected: {0}" -f $names)
        Warn 'You may also need to allow InfamousGTA6 Editor and TCP 1004-1005 / UDP 1006 / UDP 9302 inside that firewall.'
    } else {
        Ok 'No third-party firewall detected (Windows Defender Firewall is active).'
    }
} catch {
    Info 'Could not query SecurityCenter2 for third-party firewalls.'
}
Write-Host ''

# ----------------------------------------------------------------------------
# STEP 5: Turn on IPv6 if disabled (carry on over IPv4 if it cannot be enabled)
# ----------------------------------------------------------------------------
Step 5 'Checking IPv6 binding on active adapter...'

try {
    $v6 = Get-NetAdapterBinding -Name $adapter.Name -ComponentID 'ms_tcpip6' -ErrorAction Stop
    if ($v6.Enabled) {
        Ok ("IPv6 is already enabled on '{0}'." -f $adapter.Name)
    } else {
        Info ("IPv6 is disabled on '{0}'. Turning it on..." -f $adapter.Name)
        Enable-NetAdapterBinding -Name $adapter.Name -ComponentID 'ms_tcpip6' -ErrorAction Stop
        Ok ("Enabled IPv6 on '{0}'." -f $adapter.Name)
    }
} catch {
    Warn ("Could not enable IPv6 ({0}). Continuing over IPv4, which local transfers use." -f $_.Exception.Message)
}
Write-Host ''

# ----------------------------------------------------------------------------
# STEP 6: Check the PC and PS5 can see each other
# ----------------------------------------------------------------------------
Step 6 'Checking if your PC and PS5 can see each other...'

$ps5Ip = if ($env:INF_PS5_IP) { $env:INF_PS5_IP.Trim() } else { '' }
if (-not $ps5Ip) {
    $entered = Read-Host '  Enter your PS5 IP address (e.g. 192.168.1.50), or press Enter to auto-discover via UDP 9302'
    if ($entered) { $ps5Ip = $entered.Trim() }
}

# UDP 9302 PS5 Discovery probe (broadcast + optional unicast)
$discovered = @()
try {
    $udp = New-Object System.Net.Sockets.UdpClient
    $udp.EnableBroadcast = $true
    $udp.Client.ReceiveTimeout = 2200
    $probe = [System.Text.Encoding]::ASCII.GetBytes("SRCH * HTTP/1.1`r`ndevice-discovery-protocol-version:00030010`r`n")
    $bcast = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Broadcast, 9302)
    [void]$udp.Send($probe, $probe.Length, $bcast)
    if ($ps5Ip -match '^\d{1,3}(\.\d{1,3}){3}$') {
        $uni = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Parse($ps5Ip), 9302)
        [void]$udp.Send($probe, $probe.Length, $uni)
    }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    while ($sw.ElapsedMilliseconds -lt 2200) {
        try {
            $remote = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
            $bytes  = $udp.Receive([ref]$remote)
            $resp   = [System.Text.Encoding]::UTF8.GetString($bytes)
            $hostName = ''
            if ($resp -match 'host-name:([^\r\n]+)') { $hostName = $Matches[1].Trim() }
            $ipStr = $remote.Address.ToString()
            if ($discovered -notcontains $ipStr) {
                $discovered += $ipStr
                Ok ("PS5 discovery reply received from {0}{1}" -f $ipStr, $(if ($hostName) { " ($hostName)" } else { '' }))
                if (-not $ps5Ip) { $ps5Ip = $ipStr }
            }
        } catch [System.Net.Sockets.SocketException] {
            break
        }
    }
    $udp.Close()
} catch {
    Info ("UDP 9302 discovery check skipped: {0}" -f $_.Exception.Message)
}

if (-not $discovered.Count) {
    Info 'No automatic UDP 9302 discovery reply received (PS5 must be awake on the same router).'
}

if ($ps5Ip -match '^\d{1,3}(\.\d{1,3}){3}$') {
    # Subnet check
    if ($pcIp -match '^\d{1,3}(\.\d{1,3}){3}$' -and $prefixLen -ge 8 -and $prefixLen -le 30) {
        $mask = [uint32]([math]::Pow(2, 32) - [math]::Pow(2, 32 - $prefixLen))
        $toInt = { param($ip) $b = [System.Net.IPAddress]::Parse($ip).GetAddressBytes(); [Array]::Reverse($b); [BitConverter]::ToUInt32($b, 0) }
        $sameSub = ((& $toInt $pcIp) -band $mask) -eq ((& $toInt $ps5Ip) -band $mask)
        if ($sameSub) {
            Ok ("PC ({0}) and PS5 ({1}) are on the same local subnet." -f $pcIp, $ps5Ip)
        } else {
            Warn ("PC ({0}/{1}) and PS5 ({2}) appear to be on DIFFERENT subnets. Put both on the same router/VLAN." -f $pcIp, $prefixLen, $ps5Ip)
        }
    }
    # Ping check
    if (Test-Connection -ComputerName $ps5Ip -Count 2 -Quiet -ErrorAction SilentlyContinue) {
        Ok ("Ping to PS5 ({0}) succeeded! Your PC and PS5 can see each other." -f $ps5Ip)
    } else {
        Fail ("Could not ping PS5 at {0}. Check the PS5 IP, confirm it is powered on, and disable AP/client isolation on your router." -f $ps5Ip)
    }
} else {
    Info 'No PS5 IP provided. Open InfamousGTA6 Editor -> My console -> Find PlayStations to finish pairing.'
}

Write-Host ''
Write-Host '======================================================================' -ForegroundColor DarkRed
Write-Host '  Done! Return to InfamousGTA6 Editor and click "Find PlayStations".  ' -ForegroundColor Green
Write-Host '======================================================================' -ForegroundColor DarkRed
exit 0
