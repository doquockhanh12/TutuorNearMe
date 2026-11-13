param([ValidateSet('snapshot','inspect-auth','configure-cutover','configure-test','restore-test','verify','verify-fixtures','recover-history','validate-migrations')][string]$Action='inspect-auth')
$ErrorActionPreference='Stop'
if (-not ('TnmAuthV5Credential' -as [type])) {
 Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TnmAuthV5Credential {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
 struct Credential {public uint Flags;public uint Type;public string TargetName;public string Comment;
 public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;public uint CredentialBlobSize;
 public IntPtr CredentialBlob;public uint Persist;public uint AttributeCount;public IntPtr Attributes;
 public string TargetAlias;public string UserName;}
 [DllImport("advapi32.dll",EntryPoint="CredReadW",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern bool CredRead(string target,uint type,uint flags,out IntPtr ptr);
 [DllImport("advapi32.dll")]static extern void CredFree(IntPtr ptr);
 public static string Read(string account){IntPtr ptr;if(!CredRead("Supabase CLI:"+account,1,0,out ptr))return null;
 try{var c=Marshal.PtrToStructure<Credential>(ptr);var b=new byte[c.CredentialBlobSize];Marshal.Copy(c.CredentialBlob,b,0,b.Length);
 try{return Encoding.UTF8.GetString(b);}finally{Array.Clear(b,0,b.Length);}}finally{CredFree(ptr);}}
}
'@
}
$originalToken=$env:SUPABASE_ACCESS_TOKEN
try {
 if([string]::IsNullOrWhiteSpace($env:SUPABASE_ACCESS_TOKEN)){
  foreach($account in @('supabase','access-token')){
   $candidate=[TnmAuthV5Credential]::Read($account)
   if(-not [string]::IsNullOrWhiteSpace($candidate)){
    if($candidate.StartsWith('go-keyring-base64:')){$candidate=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($candidate.Substring(18)))}
    $env:SUPABASE_ACCESS_TOKEN=$candidate;break
   }
  }
 }
 if([string]::IsNullOrWhiteSpace($env:SUPABASE_ACCESS_TOKEN)){throw 'MANAGEMENT_AUTH_REQUIRED'}
 & node (Join-Path $PSScriptRoot 'auth-v5-staging.mjs') $Action
 if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
} catch {Write-Output 'BLOCKED: Staging operation could not be confirmed; credentials and internal details withheld.';exit 2}
finally{$env:SUPABASE_ACCESS_TOKEN=$originalToken;$candidate=$null}
