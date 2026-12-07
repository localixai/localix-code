# localixd: a PowerShell started in one of the daemon's terminals reads this file after the
# person's own profile (the daemon starts it with `-NoExit -Command` naming this file; nothing of
# the person's is written). It has the shell say that its prompt is ready, when a command starts
# and how it ended (OSC 133), and the folder it is in (OSC 7), so the daemon can tell its clients.
# The person's own prompt and line reader are kept and called inside.
if (-not $global:__localixd_marked) {
  $global:__localixd_marked = $true
  $global:__localixd_ran = $false
  $global:__localixd_prompt = $function:prompt
  function global:prompt {
    $code = if ($?) { 0 } elseif ($global:LASTEXITCODE) { $global:LASTEXITCODE } else { 1 }
    $esc = [char]27
    $bel = [char]7
    $said = ''
    if ($global:__localixd_ran) { $said += "$esc]133;D;$code$bel" }
    $global:__localixd_ran = $false
    $here = $executionContext.SessionState.Path.CurrentLocation
    if ($here.Provider.Name -eq 'FileSystem') {
      $path = $here.ProviderPath -replace '\\', '/'
      if (-not $path.StartsWith('/')) { $path = '/' + $path }
      $address = [uri]::EscapeUriString($path)
      $said += "$esc]7;file://$env:COMPUTERNAME$address$bel"
    }
    $said += "$esc]133;A$bel"
    $said + (& $global:__localixd_prompt)
  }
  if (Get-Command PSConsoleHostReadLine -ErrorAction SilentlyContinue) {
    $global:__localixd_read = $function:PSConsoleHostReadLine
    function global:PSConsoleHostReadLine {
      $line = & $global:__localixd_read
      $global:__localixd_ran = $true
      [Console]::Write("$([char]27)]133;C$([char]7)")
      $line
    }
  }
}
