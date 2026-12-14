#Requires -Version 7
# 譜面定数データの更新（scripts/update_score_const.py）を Windows のタスクスケジューラーに登録する。
# 同じ名前のタスクがある場合は上書きする。
#
# 使い方:
#   pwsh -File scripts/register_update_task.ps1 [-Time 04:00] [-PythonPath <pythonw.exe のパス>]
# 削除:
#   Unregister-ScheduledTask -TaskName ongeki-pscore-picker-update-score-const

param(
    # 毎日の実行時刻
    [string]$Time = "04:00",
    # 省略時は PATH 上の pythonw.exe（コンソール画面を出さずに実行できる）を使う
    [string]$PythonPath = ""
)

$ErrorActionPreference = "Stop"

$TaskName = "ongeki-pscore-picker-update-score-const"
$Root = Split-Path -Parent $PSScriptRoot
$Script = Join-Path $PSScriptRoot "update_score_const.py"

if (-not $PythonPath) {
    $PythonPath = (Get-Command pythonw.exe).Source
}

$action = New-ScheduledTaskAction -Execute $PythonPath -Argument "`"$Script`"" -WorkingDirectory $Root
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
# StartWhenAvailable: 実行時刻に PC が起動していなかった場合、次に起動したときに実行する
# MultipleInstances IgnoreNew: 前回の実行が終わっていなければ新しい実行をしない
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries
# git push に Git Credential Manager の認証情報を使うため、ログオン中のユーザーとして実行する
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
    -TaskName $TaskName `
    -Description "OngekiScoreLog から譜面定数データ（score_const.json）を更新し、変更があればコミットしてプッシュする" `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $principal `
    -Force | Out-Null

Write-Host "タスク $TaskName を登録しました（毎日 $Time に実行、Python: $PythonPath）"
Write-Host "すぐに試す場合: Start-ScheduledTask -TaskName $TaskName"
