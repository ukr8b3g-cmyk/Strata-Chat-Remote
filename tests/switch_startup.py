"""Windows only. Exercise the real UI and .lnk in a disposable directory, never live startup settings."""
from pathlib import Path
import os, subprocess, tempfile, uuid

root = Path(__file__).resolve().parents[1]
source = (root/'ModelSwitch.cs').read_text('utf-8-sig')
compiler = Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
def change(a,b):
    global source
    assert source.count(a)==1,a
    source=source.replace(a,b)

# No real startup paths, registry access, public listener or connection to Strata.
change('Environment.GetFolderPath(Environment.SpecialFolder.Startup)', 'Path.Combine(TestRoot,"startup")')
local_data='Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)'
assert source.count(local_data)==2
source=source.replace(local_data,'TestRoot')
change(r'Local\StrataModelSwitchRemoteDigits', 'SwitchQA'+uuid.uuid4().hex)
change('const string Bind="0.0.0.0"', 'const string Bind="127.0.0.1"')
change('const int Port=49375;', 'const int Port=0;')
change('new System.Threading.Thread(Discover){IsBackground=true}.Start();\n            var form=', 'var form=')
change('timer.Start();', '// No background calls in test.')
change('Dns.GetHostAddresses(Dns.GetHostName())','TestDns()')
change('using(var k=Registry.CurrentUser.OpenSubKey(RunPath))\n            return k==null?null:k.GetValue(RunName) as string;', 'return fakeRun;')
change('using(var k=Registry.CurrentUser.OpenSubKey(RunPath,true)){','using(var k=new TestRun()){')
# Only validate in-memory definitions using TASK_VALIDATE_ONLY. No task is registered.
source=source[:source.index('    static bool? StartupApproval(')]+'''
    static bool? approvalFlag;
    static bool? StartupApproval(string group,string name){return approvalFlag;}
'''+source[source.index('    static bool? ApprovalFlag('):]
change('dynamic root=Scheduler().GetFolder("\\\\");','var root=mockFolder;')
change('dynamic service=Scheduler(),root=service.GetFolder("\\\\");','dynamic service=Scheduler();var root=mockFolder;')
change('Scheduler().GetFolder("\\\\").DeleteTask(TaskName,0);','mockFolder.DeleteTask(TaskName,0);')
change('    const string TaskMarker="Strata Model Switch - sign in after 30 seconds";',r'''
    class Entry{public dynamic Definition;public bool Enabled=true;}
    class TestFolder{
        public Entry task;
        public bool fail;
        public Entry GetTask(string name){
            if(task==null)throw new System.Runtime.InteropServices.COMException("missing",unchecked((int)0x80070002));
            return task;
        }
        public void RegisterTaskDefinition(string name,dynamic definition,int flags,string user,object pw,int type,object sddl){
            if(fail)throw new IOException("test failure");
            Check(name==TaskName&&flags==(task==null?2:4)&&user==UserSid&&pw==null&&type==3,"interactive registration");
            ModelSwitch.Check(definition.Settings.ExecutionTimeLimit=="PT0S"&&!definition.Settings.DisallowStartIfOnBatteries&&!definition.Settings.StopIfGoingOnBatteries,"tray without runtime limit");
            ModelSwitch.Check(definition.Actions[1].WorkingDirectory==Path.GetDirectoryName(Application.ExecutablePath),"task working folder");
            dynamic service=Scheduler();
            service.GetFolder("\\").RegisterTaskDefinition(name,definition,1,user,null,type,null);
            dynamic restored=service.NewTask(0);
            restored.XmlText=definition.XmlText;
            task=new Entry{Definition=restored};
        }
        public void DeleteTask(string name,int flags){Check(name==TaskName,"remove only our task");task=null;}
    }
    static TestFolder mockFolder=new TestFolder();
    const string TaskMarker="Strata Model Switch - sign in after 30 seconds";''')
change('    [STAThread] static void Main(string[] args){',r'''
    static string TestRoot=AppDomain.CurrentDomain.BaseDirectory;
    static string fakeRun;
    class TestRun:IDisposable {
        public object GetValue(string key){return fakeRun;}
        public void DeleteValue(string key,bool flag){fakeRun=null;}
        public void Dispose(){}
    }
    static IPAddress[] TestDns(){throw new SocketException(11001);}
    static void Check(bool ok,string name){
        if(!ok)throw new Exception(name);
        Console.WriteLine("PASS "+name);
    }
    [STAThread] static void Main(string[] args){''')
change('                Application.Run(form);',r'''
                form.Opacity=0;
                form.ShowInTaskbar=false;
                form.Shown+=(s,e)=>form.BeginInvoke(new Action(()=>{
                    try{
                        var click=typeof(CheckBox).GetMethod("OnClick",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance);
                        string stage=Environment.GetEnvironmentVariable("SWITCH_TEST");
                        if(stage=="first"){
                            Check(!auto.Checked&&!repair.Enabled,"new installation");
                            form.Close();
                            Check(!form.IsDisposed&&!form.Visible&&tray.Visible,"close hides to tray");
                            Check(File.ReadAllText(runtimeLog).Contains("×で通知領域に格納"),"tray log");
                            form.Show();
                            fakeRun="\""+Application.ExecutablePath+"\" /tray";
                            refresh();
                            Check(auto.Checked&&repair.Enabled&&startupState.Text.Contains("旧方式"),"legacy registration");
                            repair.PerformClick();
                            Check(fakeRun==null&&auto.Checked&&SamePath(LinkTarget()),"verified shortcut and removed old registration");
                            dynamic shortcut=Link();
                            Check(shortcut.Arguments=="/tray"&&shortcut.WorkingDirectory==Path.GetDirectoryName(Application.ExecutablePath),"working folder and arguments");
                            click.Invoke(auto,new object[]{EventArgs.Empty});
                            Check(!auto.Checked&&!File.Exists(StartupLink),"disable");
                            click.Invoke(auto,new object[]{EventArgs.Empty});
                            Check(auto.Checked&&SamePath(LinkTarget()),"enable");
                            repair.PerformClick();
                            Check(Directory.GetFiles(StartupFolder,"*.lnk").Length==1,"idempotent repair");
                            Check(ApprovalFlag(new byte[]{3,0,0,0,0,0,0,0,0,0,0,0})==false&&ApprovalFlag(null)==null,"approval hint");
                            approvalFlag=false;refresh();
                            Check(auto.Checked&&startupState.Text.Contains("無効"),"disabled Windows startup warning");
                            approvalFlag=null;refresh();
                            mockFolder.fail=true;
                            try{ChangeStartup(true,true);throw new Exception("expected failure");}catch(IOException){}
                            Check(SamePath(LinkTarget()),"failure preserves shortcut");
                            mockFolder.fail=false;
                            delay.PerformClick();
                            Check(auto.Checked&&ReadDelay()==DelayState.Enabled&&!File.Exists(StartupLink),"delay replaces shortcut");
                            mockFolder.task.Enabled=false;refresh();
                            Check(startupState.Text.Contains("無効"),"disabled task warning");
                            repair.PerformClick();
                            Check(ReadDelay()==DelayState.Enabled,"repair reuses task");
                            delay.PerformClick();
                            Check(ReadDelay()==DelayState.Absent&&SamePath(LinkTarget()),"switch to regular");
                            delay.PerformClick();click.Invoke(auto,new object[]{EventArgs.Empty});
                            Check(!auto.Checked&&ReadDelay()==DelayState.Absent&&!File.Exists(StartupLink),"off removes delay");
                            click.Invoke(auto,new object[]{EventArgs.Empty});
                            form.DrawToBitmapForTest();
                        }else if(stage=="tray"||stage=="delayed"){
                            if(stage=="delayed")Check(delayedRun&&File.ReadAllText(runtimeLog).Contains("自動起動（30秒後）"),"delayed args and lifecycle log");
                            Check(!form.Visible&&tray.Visible&&auto.Checked,"tray starts hidden");
                            Check(Addresses().Contains("待っています"),"DNS not ready");
                            using(var client=new TcpClient("127.0.0.1",((IPEndPoint)listener.LocalEndpoint).Port)){
                                client.ReceiveTimeout=2000;
                                using(var stream=new StreamReader(client.GetStream()))Check(stream.ReadLine().Length==32,"listener ready");
                            }
                            Check(LastStartup(dir).Contains("待ち受け開始"),"tray status");
                            File.WriteAllText(Path.Combine(TestRoot,"passed.txt"),"tray ready");
                        }else{
                            Check(last.Text.Contains("待ち受け開始")&&auto.Checked,"manual launch keeps last startup result");
                            click.Invoke(auto,new object[]{EventArgs.Empty});
                            Check(!File.Exists(StartupLink),"clean off");
                            dynamic other=Link();other.TargetPath=Application.ExecutablePath;other.Arguments="/other";other.Save();
                            refresh();Check(!auto.Enabled&&File.Exists(StartupLink),"unrelated link untouched");
                        }
                    }catch(Exception problem){Console.Error.WriteLine(problem.ToString());Environment.ExitCode=1;}
                    finally{form.Show();exit.PerformClick();}
                }));
                Application.Run(form);'''.replace('form.DrawToBitmapForTest();',
                'using(var bitmap=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(bitmap,form.ClientRectangle);bitmap.Save(Environment.GetEnvironmentVariable("SWITCH_SCREEN"));}'))
change('MessageBox.Show("登録を変更できませんでした。\\r\\n"+ex.Message,"自動起動の設定");','throw new Exception("UI registration failed",ex);')
assert 'Registry.CurrentUser' not in source and 'SpecialFolder.Startup' not in source
assert 'SpecialFolder.LocalApplicationData' not in source and '0.0.0.0' not in source
with tempfile.TemporaryDirectory(prefix='スイッチ QA ') as d:
    path=Path(d)
    src=path/'Test.cs'
    src.write_text(source,'utf-8-sig')
    exe=path/'StrataModelSwitch-LAN.exe'
    (root/'build/startup-check').mkdir(parents=True,exist_ok=True)
    env=dict(os.environ,LIB='',SWITCH_SCREEN=str(root/'build/startup-check/settings.png'))
    subprocess.run([str(compiler),'/nologo','/codepage:65001','/r:System.Web.Extensions.dll','/r:System.Security.dll','/r:Microsoft.CSharp.dll','/win32icon:'+str(root/'StrataChat.ico'),'/out:'+str(exe),str(src)],check=True,env=env)
    for stage in ('first','tray','delayed','manual'):
        if stage=='tray':
            link=path/'startup'/'Strata Model Switch.lnk'
            assert link.exists()
            subprocess.run(['powershell.exe','-NoProfile','-Command',
                            "$ErrorActionPreference='Stop';$p=Start-Process -FilePath $env:QA_LINK -WindowStyle Hidden -Wait -PassThru;exit $p.ExitCode"],
                           env=dict(env,SWITCH_TEST=stage,QA_LINK=str(link)),cwd=d,check=True,timeout=15)
            assert (path/'passed.txt').read_text()=='tray ready'
            print('PASS actual startup shortcut launched, hidden tray, DNS offline, TCP ready')
        else:
            args=['/tray','/delayed'] if stage=='delayed' else []
            subprocess.run([str(exe),*args],check=True,env=dict(env,SWITCH_TEST=stage),cwd=d,timeout=12)
        assert "終了ボタンで終了" in (path/"StrataModelSwitchRemote/lifecycle.log").read_text("utf-8-sig").splitlines()[-1]
