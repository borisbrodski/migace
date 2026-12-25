@echo off
rem Starts the runner of MIG-Ace on Windows.
rem It needs Java 11 or newer: the one of JAVA_HOME, or else the "java" of the PATH.
setlocal

rem The folder of the download: the one above the folder of this script.
set "MIGACE_HOME=%~dp0.."

if defined JAVA_HOME (
    set "JAVA_EXE=%JAVA_HOME%\bin\java.exe"
) else (
    set "JAVA_EXE=java"
)
"%JAVA_EXE%" -version >nul 2>&1
if errorlevel 1 (
    echo migace-runner needs Java 11 or newer, and found none. Install one, or set JAVA_HOME to the folder of one. 1>&2
    exit /b 2
)

rem The star is for Java: every JAR of the folder lib.
"%JAVA_EXE%" "-Dmigace.home=%MIGACE_HOME%" -cp "%MIGACE_HOME%\lib\*" org.openbrod.migace.Main %*
exit /b %ERRORLEVEL%
