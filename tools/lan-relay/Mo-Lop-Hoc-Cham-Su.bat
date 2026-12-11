@echo off
chcp 65001 >nul
setlocal EnableExtensions

title Cham Su - Khoi dong Lop hoc LAN (1-Click)

echo ==============================================================
echo   CHAM SU - KHOI DONG MAY CHU LOP HOC LAN (ZERO-PII)
echo ==============================================================
echo.

rem 1. Kiem tra Node.js
where node >nul 2>&1
if errorlevel 1 (
  echo [LOI] May tinh chua cai dat Node.js!
  echo.
  echo Huong dan cai dat nhanh cho Giao vien ^(chi lam 1 lan^):
  echo   1. Mo trinh duyet vao: https://nodejs.org
  echo   2. Bam nut tai ban "LTS" ^(vi du: Node.js 20 LTS hoac 22 LTS^).
  echo   3. Chay file vua tai, bam Next lien tuc den khi Finish.
  echo   4. Nhay dup lai file Mo-Lop-Hoc-Cham-Su.bat nay.
  echo.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Da phat hien Node.js %NODE_VER%

rem 2. Chuyen thu muc lam viec ve goc du an
cd /d "%~dp0..\.."
set "PORT=4173"

rem 3. Tu dong build frontend/dist neu chua ton tai
if not exist "frontend\dist\index.html" (
  echo.
  echo [THONG BAO] Chua co goi tinh frontend\dist. Dang tu dong build ^(lan dau mat ~15-30 giay^)...
  if not exist "node_modules" (
    echo [THONG BAO] Dang cai dat thu vien du an ^(npm install^)...
    call npm install
    if errorlevel 1 (
      echo [LOI] Khong the cai dat thu vien. Hay kiem tra ket noi mang lan dau va thu lai.
      pause
      exit /b 1
    )
  )
  call npm run build
  if errorlevel 1 (
    echo [LOI] Qua trinh build frontend that bai. Vui long xem thong bao loi phia tren.
    pause
    exit /b 1
  )
  echo [OK] Da build xong frontend\dist!
)

echo.
echo [SAN SANG] Dang bat may chu LAN Relay tai cong %PORT%...
echo   - Trang ma QR chieu bang : http://localhost:%PORT%/teacher-qr
echo   - Giao dien Lop hoc      : http://localhost:%PORT%/classroom.html
echo.
echo [LUU Y] Giu cua so den nay mo trong suot tiet hoc.
echo         Dong cua so hoac nhan Ctrl+C de tat may chu khi het gio.
echo.

rem 4. Mo trinh duyet toi trang ma QR va giao dien lop hoc sau 2 giay
start /b cmd /c "timeout /t 2 /nobreak >nul && start "" "http://localhost:%PORT%/teacher-qr" && start "" "http://localhost:%PORT%/classroom.html""

rem 5. Khoi chay may chu LAN Relay (che do nen Brotli/Gzip + RAM Cache + Zero-PII)
node tools\lan-relay\server.mjs --port=%PORT%

echo.
echo May chu LAN Relay da dung.
pause
endlocal
