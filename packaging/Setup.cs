using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;
using System.Runtime.InteropServices;

class Setup {
#if SWITCH
    const string Name="Strata Model Switch", Folder="StrataModelSwitchRemote", FileName="StrataModelSwitch.exe";
#else
    const string Name="Strata Chat Remote", Folder="StrataChatRemote", FileName="StrataChat.exe";
#endif
    static string SpecialPath(Environment.SpecialFolder folder) {
#if QA_INSTALL
        string path=Path.Combine(Environment.GetEnvironmentVariable("STRATA_INSTALL_TEST"),folder.ToString());
        Directory.CreateDirectory(path);
        return path;
#else
        return Environment.GetFolderPath(folder);
#endif
    }
    static void Link(Environment.SpecialFolder folder,string target) {
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(Path.Combine(SpecialPath(folder),Name+".lnk"));
        link.TargetPath=target;link.WorkingDirectory=Path.GetDirectoryName(target);
        link.IconLocation=target+",0";link.Save();
    }
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();
        try{
            bool extract=args.Length==2 && args[0]=="--extract";
            string root=extract ? Path.GetFullPath(args[1]) : Path.Combine(SpecialPath(Environment.SpecialFolder.LocalApplicationData),"Programs",Folder);
            if(!Environment.Is64BitOperatingSystem)throw new Exception("64ビット版 Windows が必要です。");
#if !QA_INSTALL
            if(!extract && MessageBox.Show("現在のユーザーにインストールし、デスクトップとスタートメニューに登録します。\n更新の場合は対象アプリを終了してください。\n\n"+root,Name,MessageBoxButtons.OKCancel)!=DialogResult.OK)return 0;
#endif
            if(extract&&Directory.Exists(root))throw new Exception("展開先が既にあります。");
            Directory.CreateDirectory(root);
            string path=extract?root:Path.Combine(root,"app");
            if(!extract && Directory.Exists(path) && !File.Exists(Path.Combine(path,"remote-package.txt")))
                throw new Exception("インストール先を確認してください。");
            string stage=extract?root:Path.Combine(root,"install-"+Guid.NewGuid().ToString("N").Substring(0,12));
            if(!extract && Directory.Exists(stage))throw new Exception("セットアップを再実行してください。");
            Directory.CreateDirectory(stage);
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
            using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)){
                foreach(var e in zip.Entries){
                    string file=Path.GetFullPath(Path.Combine(stage,e.FullName));
                    if(!file.StartsWith(stage+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new Exception("Invalid package path");
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    e.ExtractToFile(file);
                }
            }
            if(extract)return 0;
            string prev=Path.Combine(root,"previous-"+Guid.NewGuid().ToString("N").Substring(0,12));
            if(Directory.Exists(path)){
                if(!File.Exists(Path.Combine(path,"remote-package.txt")))throw new Exception("インストール先を確認してください。");
                Directory.Move(path,prev);
            }
            try{Directory.Move(stage,path);}
            catch{if(Directory.Exists(prev)&&!Directory.Exists(path))Directory.Move(prev,path);throw;}
            string target=Path.Combine(path,FileName);
            Link(Environment.SpecialFolder.DesktopDirectory,target);
            Link(Environment.SpecialFolder.Programs,target);
#if !QA_INSTALL
            if(MessageBox.Show("インストールが完了しました。起動しますか？",Name,MessageBoxButtons.YesNo)==DialogResult.Yes)
                Process.Start(new ProcessStartInfo(target){WorkingDirectory=path});
#endif
            return 0;
        } catch(Exception e){
#if QA_INSTALL
            Console.Error.WriteLine(e.Message);
#else
            MessageBox.Show(e.Message,Name);
#endif
            return 1;
        }
    }
}
