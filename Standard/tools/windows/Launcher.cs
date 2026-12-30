using System;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using System.Windows.Forms;
[assembly: AssemblyTitle("Strata Chat")]
[assembly: AssemblyProduct("Strata Chat Standard")]
[assembly: AssemblyDescription("Strata Chat Standard / Windows x64")]
[assembly: AssemblyVersion("1.0.0.0")]

class Launcher {
    static string Home=AppDomain.CurrentDomain.BaseDirectory;
    static string Exe=Assembly.GetExecutingAssembly().Location;
    static int Shortcut(){
        string link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"Strata Chat Standard.lnk");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut=shell.CreateShortcut(link);
        if(File.Exists(link)) return String.Equals((string)shortcut.TargetPath,Exe,StringComparison.OrdinalIgnoreCase)?0:3;
        shortcut.TargetPath=Exe;
        shortcut.WorkingDirectory=Home;
        shortcut.Description="Strata Chat Standard";
        shortcut.IconLocation=Exe+",0";
        shortcut.Save();
        return File.Exists(link)?0:1;
    }
    [STAThread] static int Main(string[] args){
        bool quiet=args.Length==1 && args[0]=="--no-browser";
        bool link=args.Length==1 && args[0]=="--shortcut";
        try{
            if(link)return Shortcut();
            string app=File.Exists(Path.Combine(Home,"app","app.py"))?Path.Combine(Home,"app"):Home;
            string python=Path.Combine(app,"runtime","python.exe");
            if(!File.Exists(python)||!File.Exists(Path.Combine(app,"app.py")))
                throw new IOException("必要なファイルがありません。ZIPをすべて展開し、フォルダーの中から起動してください。");
            var psi=new ProcessStartInfo(python,"-I -B -X utf8 app.py --desktop"+(quiet?" --no-browser":""));
            psi.WorkingDirectory=app;
            psi.UseShellExecute=false;
            psi.CreateNoWindow=true;
            using(Process p=Process.Start(psi)){
                p.WaitForExit();
                if(p.ExitCode!=0)throw new IOException("起動または実行に失敗しました。展開先への書き込み権限と、ファイルが揃っているかを確認してください。");
            }
            return 0;
        }catch(Exception error){
            if(!quiet&&!link)MessageBox.Show(error.Message,"Strata Chat Standard",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}