Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

ProfileDir = WshShell.ExpandEnvironmentStrings("%USERPROFILE%") & "\.donidcr-debug-profile"
ChromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
EdgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

If fso.FileExists(ChromePath) Then
  BrowserExe = ChromePath
ElseIf fso.FileExists(EdgePath) Then
  BrowserExe = EdgePath
Else
  WScript.Quit 1
End If

' 3 = SW_SHOWMAXIMIZED (forces a visible foreground window even when spawned from a hidden Node server)
Cmd = """" & BrowserExe & """ --remote-debugging-port=9222 --user-data-dir=""" & ProfileDir & """ --no-first-run --no-default-browser-check --new-window https://online.donidcr.gov.np/"
WshShell.Run Cmd, 3, False
