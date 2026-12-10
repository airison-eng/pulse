@echo off
setlocal
title Meu Pulso - Iniciar (porta 4321)

if /I "%~1"=="/servidor" goto SERVIDOR

set "PASTA=D:\pulse-meu"
cd /d "%PASTA%" || (echo ERRO: pasta %PASTA% nao encontrada. & pause & exit /b 1)

set "IP=127.0.0.1"
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.PrefixOrigin -eq 'Dhcp' -and $_.IPAddress -ne '127.0.0.1' } | Select-Object -First 1).IPAddress"`) do set "IP=%%i"

echo.
echo ============================================================
echo  MEU PULSO - Inicializador (copia de trabalho)
echo ============================================================
echo  Pasta : %PASTA%
echo  IP    : %IP%
echo  Porta : 4321
echo.

curl.exe -s -o nul -m 2 http://127.0.0.1:4321/api/health
if not errorlevel 1 goto ABRIR

echo  Iniciando o servidor em uma janela separada...
start "Meu Pulso - Servidor" cmd /c ""%~f0" /servidor"

echo  Aguardando o servidor ficar pronto...
set /a TENT=0
:ESPERA
curl.exe -s -o nul -m 2 http://127.0.0.1:4321/api/health
if not errorlevel 1 goto ABRIR
set /a TENT+=1
if %TENT% GEQ 40 (
  echo.
  echo  ERRO: o servidor nao respondeu apos 40 tentativas.
  echo  Veja a janela "Meu Pulso - Servidor" para o motivo.
  pause
  exit /b 1
)
ping -n 2 127.0.0.1 >nul
goto ESPERA

:ABRIR
echo  Abrindo o navegador...
start "" "http://%IP%:4321/admin"
echo.
echo  Pronto! Endereco: http://%IP%:4321/admin
echo  Para parar o servidor, feche a janela "Meu Pulso - Servidor".
echo.
exit /b 0

:SERVIDOR
cd /d "D:\pulse-meu"
set "HOST=0.0.0.0"
set "PORT=4321"
npm start > "D:\pulse-meu\servidor.log" 2>&1
exit /b 0
