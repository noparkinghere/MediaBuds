const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { mediaExtensions } = require('@mediabuds/core');

// The shell can return an OpenWith candidate even when it still prompts for an app.
function confirmedDefaults(output) {
  return output.split(/\r?\n/).filter(Boolean).flatMap(line => {
    const [ext, choice] = line.split('|');
    return [`mediabuds.${ext}`, 'applications\\mediabuds.exe'].includes(choice?.toLowerCase()) ? [ext] : [];
  });
}

async function windowsDefaults(executable) {
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    Add-Type -Namespace Shell -Name Associations -MemberDefinition '
      [System.Runtime.InteropServices.DllImport("Shlwapi.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
      public static extern int AssocQueryString(uint flags, uint str, string ext, string verb, System.Text.StringBuilder output, ref uint size);
    '
    foreach ($ext in $env:MEDIABUDS_FORMATS.Split(',')) {
      [uint32]$size = 32768
      $buffer = New-Object System.Text.StringBuilder 32768
      # ASSOCSTR_EXECUTABLE = 2
      $result = [Shell.Associations]::AssocQueryString(0, 2, ".$ext", "open", $buffer, [ref]$size)
      if ($result -eq 0 -and $buffer.ToString() -eq $env:MEDIABUDS_TARGET) {
        $choice = [Microsoft.Win32.Registry]::GetValue("HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.$ext\UserChoice", "ProgId", "")
        "$ext|$choice"
      }
    }`;
  const { stdout } = await promisify(execFile)(
    path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 15000, env: { ...process.env, MEDIABUDS_TARGET: executable,
      MEDIABUDS_FORMATS: Object.values(mediaExtensions).flat().join(',') } }
  );
  return confirmedDefaults(stdout);
}

module.exports = { windowsDefaults, confirmedDefaults };
