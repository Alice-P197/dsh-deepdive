# DeepDive: report the OS foreground window (hwnd, title, process) while a takeover is active.
# Started/stopped by the island main process; exits when its parent process is gone.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class DdFgWin {
  public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
}
"@
$last = ''
$n = 0
while ($true) {
  $n++
  if ($ParentPid -gt 0 -and ($n % 12 -eq 0)) {
    try { [void][System.Diagnostics.Process]::GetProcessById($ParentPid) } catch { break }
  }
  $h = [DdFgWin]::GetForegroundWindow()
  if ($h -ne [IntPtr]::Zero -and [DdFgWin]::IsWindowVisible($h)) {
    $len = [DdFgWin]::GetWindowTextLength($h)
    $sb = New-Object System.Text.StringBuilder ($len + 2)
    [void][DdFgWin]::GetWindowText($h, $sb, $sb.Capacity)
    $title = $sb.ToString().Trim()
    $winPid = [uint32]0
    [void][DdFgWin]::GetWindowThreadProcessId($h, [ref]$winPid)
    $rect = New-Object DdFgWin+RECT
    [void][DdFgWin]::GetWindowRect($h, [ref]$rect)
    $w = $rect.R - $rect.L; $ht = $rect.B - $rect.T
    if ($title -and $title -ne 'DeepDive' -and $w -ge 40 -and $ht -ge 40) {
      $proc = ''
      try { $proc = [System.Diagnostics.Process]::GetProcessById([int]$winPid).ProcessName } catch {}
      $json = ([ordered]@{ hwnd = [string]$h.ToInt64(); title = $title; process = $proc } | ConvertTo-Json -Compress)
      if ($json -ne $last -or ($n % 4 -eq 0)) { Write-Output $json; $last = $json }
    }
  }
  Start-Sleep -Milliseconds 450
}
