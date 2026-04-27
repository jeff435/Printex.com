@echo off
echo ========================================================
echo PRINTEX LOCAL INVENTORY SYSTEM INITIALIZATION
echo ========================================================
echo.
echo Installing requirements (this may take a moment on the first run)...
call npm install
echo.
echo Starting the Local Server...
call npm run dev
pause
