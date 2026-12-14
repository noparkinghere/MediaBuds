# Only operate on the visible Windows Settings page and its exact file-type dialog.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$element = [Windows.Automation.AutomationElement]
$tree = [Windows.Automation.TreeScope]
$all = [Windows.Automation.Condition]::TrueCondition
$walker = [Windows.Automation.TreeWalker]::ControlViewWalker

function Find-FormatButton($ext) {
  $window = $element::RootElement.FindAll($tree::Children, $all) |
    Where-Object { $_.Current.ClassName -eq 'ApplicationFrameWindow' -and $_.Current.Name -in '设置','Settings' } |
    Select-Object -First 1
  if (!$window) { return }
  $buttons = $window.FindAll($tree::Descendants, $all) |
    Where-Object { $_.Current.ControlType -eq [Windows.Automation.ControlType]::Button }
  if (!($buttons | Where-Object { $_.Current.Name -eq 'MediaBuds' })) { return }
  $button = $buttons | Where-Object { $_.Current.Name -like ".$ext,*" } | Select-Object -First 1
  if ($button -and (Get-Process -Id $button.Current.ProcessId).Name -eq 'SystemSettings') { return $button }
  # The list is virtualized. Reveal more rows without clicking any other format.
  $rows = @($buttons | Where-Object { $_.Current.Name -match '^\.[a-z0-9]+,' })
  if (!$rows.Count) { return }
  $edge = if (".$ext," -lt $rows[0].Current.Name) { $rows[0] } else { $rows[-1] }
  if ($edge) { $edge.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() }
}

function Set-MediaBudsChoice($ext) {
  $button = $null
  for ($i=0; $i -lt 16 -and !$button; $i++) {
    Start-Sleep -Milliseconds 200
    $button = Find-FormatButton $ext
  }
  if (!$button) { throw "Settings row unavailable: $ext" }
  $button.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView()
  Start-Sleep -Milliseconds 350
  $button.SetFocus()
  Start-Sleep -Milliseconds 150
  if (!$button.Current.HasKeyboardFocus) { throw 'Settings lost focus' }
  $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
  for ($i=0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 100
    $focused = $element::FocusedElement
    if (!$focused -or (Get-Process -Id $focused.Current.ProcessId).Name -ne 'OpenWith') { continue }
    $dialog = if ($focused.Current.Name -in '设置默认值','Set default') { $walker.GetParent($focused) } else { $focused }
    if ($dialog.Current.Name -notin "为 .$ext 文件选择默认应用","Select a default app for .$ext files") { continue }
    $items = $dialog.FindAll($tree::Descendants,$all)
    $confirm = $items | Where-Object { $_.Current.ControlType -eq [Windows.Automation.ControlType]::Button -and $_.Current.Name -in '设置默认值','Set default' } | Select-Object -First 1
    if (!$confirm) { continue }
    foreach ($item in $items) {
      if ($item.Current.ControlType -ne [Windows.Automation.ControlType]::ListItem) { continue }
      if ($item.Current.Name -notmatch '^MediaBuds(，新标记|, New)?$') { continue }
      $choice = $item.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
      $choice.Select()
      Start-Sleep -Milliseconds 200
      if (!$choice.Current.IsSelected -or $element::FocusedElement.Current.ProcessId -ne $confirm.Current.ProcessId) {
        throw 'Selection interrupted'
      }
      $confirm.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
      Start-Sleep -Milliseconds 500
      return
    }
    throw 'MediaBuds not listed'
  }
  throw "Default picker unavailable: $ext"
}

foreach ($ext in $env:MEDIABUDS_CHANGES.Split(',')) {
  if ($ext -notmatch '^[a-z0-9]+$') { throw 'Invalid extension' }
  Set-MediaBudsChoice $ext
}
