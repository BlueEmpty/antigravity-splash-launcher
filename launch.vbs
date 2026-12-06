Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")
baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
portableExe = baseDir & "\AntigravitySplash.exe"
devExe = baseDir & "\node_modules\electron\dist\electron.exe"
WshShell.CurrentDirectory = baseDir
If fso.FileExists(portableExe) Then
  WshShell.Run """" & portableExe & """", 0, False
Else
  WshShell.Run """" & devExe & """ .", 0, False
End If
