' 无窗口启动 watch.mjs。
'
' 计划任务每 10 分钟调它一次。直接让计划任务跑 node.exe 的话，每次都会弹一个
' 控制台窗口——屏幕闪一下、焦点被抢走。走 wscript 的 Run(..., 0, False)
' 是隐藏窗口启动，问题就没了。
'
' 改 node 路径或脚本位置，改下面两行即可。

Dim sh, nodePath, scriptPath
nodePath = "C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
scriptPath = "E:\dsh-memory-v3\tools\watch.mjs"

Set sh = CreateObject("WScript.Shell")
sh.Run """" & nodePath & """ """ & scriptPath & """", 0, False
