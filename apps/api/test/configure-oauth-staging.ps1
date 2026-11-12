param(
  [ValidateSet('google','facebook')][string]$Provider,
  [string]$GoogleCredentialFile,
  [switch]$Apply
)
$ErrorActionPreference = 'Stop'
# Reuse only the current user's Supabase CLI credential; never enumerate other services.
if (-not ('TnmSupabaseCredential' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TnmSupabaseCredential {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct Credential {public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public uint CredentialBlobSize;
    public IntPtr CredentialBlob; public uint Persist; public uint AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;}
  [DllImport("advapi32.dll",EntryPoint="CredReadW",CharSet=CharSet.Unicode,SetLastError=true)]
  static extern bool CredRead(string target,uint type,uint flags,out IntPtr credential);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr credential);
  public static string Read(string account) {
    IntPtr ptr; if(!CredRead("Supabase CLI:"+account,1,0,out ptr)) return null;
    try {var record=Marshal.PtrToStructure<Credential>(ptr);var bytes=new byte[record.CredentialBlobSize];
      Marshal.Copy(record.CredentialBlob,bytes,0,bytes.Length);
      try {return Encoding.UTF8.GetString(bytes);} finally {Array.Clear(bytes,0,bytes.Length);}}
    finally {CredFree(ptr);}
  }
}
'@
}
$originalToken=$env:SUPABASE_ACCESS_TOKEN
try {
  if ([string]::IsNullOrWhiteSpace($env:SUPABASE_ACCESS_TOKEN)) {
    foreach($account in @('supabase','access-token')) {
      $candidate=[TnmSupabaseCredential]::Read($account)
      if(-not [string]::IsNullOrWhiteSpace($candidate)) {
        if($candidate.StartsWith('go-keyring-base64:')) {$candidate=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($candidate.Substring(18)))}
        $env:SUPABASE_ACCESS_TOKEN=$candidate;break
      }
    }
  }
  if ([string]::IsNullOrWhiteSpace($env:SUPABASE_ACCESS_TOKEN)) {throw 'MANAGEMENT_AUTH_REQUIRED'}
  $runner=Join-Path $PSScriptRoot "configure-$Provider-staging.mjs"
  $runnerArgs=@($runner)
  if($Provider -eq 'google') {
    if([string]::IsNullOrWhiteSpace($GoogleCredentialFile)){throw 'GOOGLE_FILE_REQUIRED'}
    $runnerArgs+=$GoogleCredentialFile
  }
  $runnerArgs+='--credentials-only'
  if($Apply){$runnerArgs+='--apply'}
  & node @runnerArgs
  if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
} catch {
  Write-Output 'BLOCKED: OAuth provider configuration could not be completed; credentials and internal errors withheld.'
  exit 2
} finally {
  $env:SUPABASE_ACCESS_TOKEN=$originalToken
  $candidate=$null
}
