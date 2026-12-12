@echo off
rem Builds AeSampler.exe with the C# compiler that ships with Windows (.NET Framework 4.8). No SDK needed.
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /platform:x64 /target:exe /out:"%~dp0AeSampler.exe" "%~dp0Sampler.cs"
