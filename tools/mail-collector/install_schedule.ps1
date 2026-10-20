# 메일 수집기 정기 실행 등록(docs/mail-collector-contract.md §8).
# 평일, 시작~끝 시각 동안 간격마다 collect.py 를 현재 사용자로(관리자 권한 없이) 돌린다. 창 없이 pyw 로 실행한다.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File install_schedule.ps1 [-StartHour 7] [-EndHour 19] [-IntervalMin 60] [-RunNow]
#   ... -Show     만들 작업의 정의만 보여 준다(등록하지 않는다)
#   ... -Remove   등록한 작업을 지운다
#   ... -Judge    받은 뒤 회신 대기 줄을 할 일 파일에 붙인다(collect.py --judge, 명세 §10)
#
# 먼저 터미널에서 한 번 collect.py 를 실행해 계정·비밀번호를 저장해 둔다(작업 스케줄러에서는 묻지 못한다 — 종료 코드 5).
param(
    [int]$StartHour = 7,
    [int]$EndHour = 19,
    [int]$IntervalMin = 60,
    [switch]$RunNow,
    [switch]$Show,
    [switch]$Remove,
    [switch]$Judge
)
$ErrorActionPreference = 'Stop'
$TaskName = 'wiki-radar-mail-collector'

if ($Remove) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Output "작업을 지웠습니다: $TaskName"
    } else {
        Write-Output "등록된 작업이 없습니다: $TaskName"
    }
    return
}

if ($EndHour -le $StartHour -or $StartHour -lt 0 -or $EndHour -gt 24 -or $IntervalMin -lt 5) {
    throw '시각·간격이 올바르지 않습니다(0 <= StartHour < EndHour <= 24, IntervalMin >= 5)'
}

$collect = Join-Path $PSScriptRoot 'collect.py'
$pyw = (Get-Command pyw.exe -ErrorAction SilentlyContinue).Source
if (-not $pyw) { throw 'pyw.exe(파이썬 런처)를 찾지 못했습니다' }
$arguments = "-3 -X utf8 `"$collect`""
if ($Judge) { $arguments += ' --judge' }
$at = (Get-Date).Date.AddHours($StartHour)

$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday -At $at
$repeat = New-ScheduledTaskTrigger -Once -At $at -RepetitionInterval (New-TimeSpan -Minutes $IntervalMin) -RepetitionDuration (New-TimeSpan -Hours ($EndHour - $StartHour))
$trigger.Repetition = $repeat.Repetition
$action = New-ScheduledTaskAction -Execute $pyw -Argument $arguments -WorkingDirectory $PSScriptRoot
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew

if ($Show) {
    Write-Output "작업 이름: $TaskName (등록하지 않음 — -Show)"
    Write-Output "실행: $pyw $arguments"
    Write-Output "작업 폴더: $PSScriptRoot"
    Write-Output ("때: 평일 {0:00}:00 부터 {1}시간 동안 {2}분마다" -f $StartHour, ($EndHour - $StartHour), $IntervalMin)
    Write-Output "사용자: $env:USERDOMAIN\$env:USERNAME (로그온한 동안, 관리자 권한 없음)"
    return
}

Register-ScheduledTask -TaskName $TaskName -Trigger $trigger -Action $action -Principal $principal -Settings $settings -Force | Out-Null
Write-Output "작업을 등록했습니다: $TaskName"
if ($RunNow) {
    Start-ScheduledTask -TaskName $TaskName
    Write-Output '지금 한 번 실행했습니다. 결과는 %LOCALAPPDATA%\wiki-radar-mail\logs\run.log'
}
