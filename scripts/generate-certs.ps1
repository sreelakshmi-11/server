# Generate self-signed certificates for local HTTPS (Windows)
$ErrorActionPreference = "Stop"
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Out = Join-Path $Dir "..\certs"
New-Item -ItemType Directory -Force -Path $Out | Out-Null

$cert = New-SelfSignedCertificate `
  -DnsName "localhost" `
  -CertStoreLocation "Cert:\CurrentUser\My" `
  -NotAfter (Get-Date).AddYears(1) `
  -KeyAlgorithm RSA `
  -KeyLength 2048

$certPath = Join-Path $Out "cert.pem"
$keyPath = Join-Path $Out "key.pem"

# Export cert to PEM (requires OpenSSL or use certutil)
# Fallback: create placeholder and instruct user
if (Get-Command openssl -ErrorAction SilentlyContinue) {
  $pwdPath = Join-Path $Out "temp.pfx"
  $pwd = ConvertTo-SecureString -String "tmp" -Force -AsPlainText
  Export-PfxCertificate -Cert $cert -FilePath $pwdPath -Password $pwd | Out-Null
  openssl pkcs12 -in $pwdPath -out $certPath -nokeys -passin pass:tmp
  openssl pkcs12 -in $pwdPath -nocerts -out $keyPath -nodes -passin pass:tmp
  Remove-Item $pwdPath -Force
  Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force
  Write-Host "Created $certPath and $keyPath"
} else {
  Write-Host "OpenSSL not found. Run this in Git Bash or WSL, or use generate-certs.sh"
  Write-Host "Alternatively, install OpenSSL and run: ./scripts/generate-certs.sh"
  exit 1
}
