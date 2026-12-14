param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$DemandName,

    [Parameter(Mandatory = $false, Position = 1)]
    [string]$OutputRoot
)

$ErrorActionPreference = "Stop"

function Resolve-ScriptPath {
    param([string]$Path)

    if ([string]::IsNullOrWhiteSpace($Path)) {
        return $null
    }

    return $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$WorkflowDir = Split-Path -Parent $ScriptDir
$RootDir = Split-Path -Parent $WorkflowDir

if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
    $OutputRoot = Join-Path (Split-Path -Parent $RootDir) "ai-workspaces"
}

$OutputRoot = Resolve-ScriptPath $OutputRoot
& node (Join-Path $ScriptDir 'init-workspace.js') $DemandName $OutputRoot
if ($LASTEXITCODE -ne 0) { throw "Workspace initialization failed" }
