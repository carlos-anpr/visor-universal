# Definiciones compartidas por registrar-abrir-con.ps1 y desregistrar-abrir-con.ps1.
# Todo vive en HKCU:\Software\Classes; no se requiere administrador.

$ClassesRoot  = 'HKCU:\Software\Classes'
$ExeName      = 'visor-universal.exe'
$FriendlyName = 'Visor Universal'
$AppKey       = "$ClassesRoot\Applications\$ExeName"

$Extensiones = @(
    '.pdf', '.docx', '.doc', '.rtf',
    '.xlsx', '.xlsm', '.xls', '.ods', '.csv', '.tsv',
    '.pptx', '.ppsx', '.potx',
    '.md', '.markdown', '.json', '.jsonc', '.xml', '.yaml', '.yml', '.toml',
    '.html', '.htm', '.svg', '.txt', '.log', '.ini',
    '.js', '.ts', '.py', '.rs', '.css', '.sql',
    '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.avif'
)

if (-not ('VisorUniversal.ShellAssoc' -as [type])) {
    Add-Type -Namespace VisorUniversal -Name ShellAssoc -MemberDefinition @'
[DllImport("shell32.dll")]
public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

[DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
public static extern int AssocQueryString(int flags, int str, string pszAssoc, string pszExtra,
    System.Text.StringBuilder pszOut, ref uint pcchOut);

public static string Query(string ext, int what) {
    uint n = 1024;
    var sb = new System.Text.StringBuilder((int)n);
    int hr = AssocQueryString(0, what, ext, null, sb, ref n);
    return hr == 0 ? sb.ToString() : "";
}
'@
}

function Update-ShellAsociaciones {
    # SHCNE_ASSOCCHANGED = 0x08000000, SHCNF_IDLIST = 0
    [VisorUniversal.ShellAssoc]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
}

function Get-ValorDefecto([string]$Ruta) {
    if (-not (Test-Path -LiteralPath $Ruta)) { return '<sin clave>' }
    $v = (Get-Item -LiteralPath $Ruta).GetValue('')
    if ($null -eq $v) { return '<sin valor>' }
    return [string]$v
}

# Estado de la asociación predeterminada de cada extensión:
# (Default) en HKCU y en HKCR, ProgId de UserChoice y el ejecutable que resuelve el Shell.
function Get-AsociacionesPredeterminadas {
    $r = [ordered]@{}
    foreach ($ext in $Extensiones) {
        $uc = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext\UserChoice"
        $progId = if (Test-Path -LiteralPath $uc) { (Get-ItemProperty -LiteralPath $uc -ErrorAction SilentlyContinue).ProgId } else { '' }
        $r[$ext] = [pscustomobject]@{
            HkcuDefault = Get-ValorDefecto "$ClassesRoot\$ext"
            HkcrDefault = Get-ValorDefecto "Registry::HKEY_CLASSES_ROOT\$ext"
            UserChoice  = [string]$progId
            Ejecutable  = [VisorUniversal.ShellAssoc]::Query($ext, 2)  # ASSOCSTR_EXECUTABLE
        }
    }
    return $r
}

function Compare-Asociaciones($Antes, $Despues) {
    foreach ($ext in $Antes.Keys) {
        $a = $Antes[$ext]; $d = $Despues[$ext]
        foreach ($campo in 'HkcuDefault', 'HkcrDefault', 'UserChoice', 'Ejecutable') {
            # Que la clave .<ext> pase de no existir a existir (sin valor) no cambia nada.
            if ($campo -like 'Hk*Default' -and $a.$campo -in '<sin clave>', '<sin valor>' -and $d.$campo -in '<sin clave>', '<sin valor>') { continue }
            if ($a.$campo -ne $d.$campo) { "$ext.$campo '$($a.$campo)' -> '$($d.$campo)'" }
        }
    }
}
