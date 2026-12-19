using System.Net.Security;
using System.Security.Cryptography.X509Certificates;
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Drawing;
using Microsoft.Win32;

class ModelSwitch {
#if TEST
    const string Bind="127.0.0.1", Peer="127.0.0.1";
    const int Port=49378, HostPort=49379;
#else
#if PAIR_TEST
    const string Bind="127.0.0.1";
    const int Port=49378;
    static int HostPort=49379, SharePort=49379;
#else
    const string Bind="0.0.0.0";
    const int Port=49375;
    static int HostPort=47831, SharePort=47832;
#endif
    static string Identity,Store;
    static DateTime expires;
#if !TEST
    static volatile X509Certificate2 cert;
    static readonly object gate = new object();
    static string Issue(){
        using(var rsa=new RSACng(2048)){
            var req=new CertificateRequest("CN=StrataModelSwitch",rsa,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
            var c=req.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1),DateTimeOffset.UtcNow.AddMinutes(6));
            c=new X509Certificate2(c.Export(X509ContentType.Pfx));using(var hash=SHA256.Create()){
                var bytes=hash.ComputeHash(c.RawData);
                var digits=(BitConverter.ToUInt64(bytes,0)%1000000000000UL).ToString("D12");
                lock(gate){cert=c;expires=DateTime.UtcNow.AddMinutes(5);}
                return digits.Substring(0,4)+" "+digits.Substring(4,4)+" "+digits.Substring(8);
            }
        }
    }
    static void Register(NetworkStream stream,IPAddress ip){
        X509Certificate2 c;
        lock(gate){c=cert;if(c==null||DateTime.UtcNow>=expires)return;}
        using(var tls=new SslStream(stream,true)){
            tls.AuthenticateAsServer(c,false,System.Security.Authentication.SslProtocols.Tls12,false);
            int registration=tls.ReadByte();if(registration!=1&&registration!=4)return;
            lock(gate){if(c!=cert||DateTime.UtcNow>=expires)return;cert=null;}
#if !PAIR_TEST
            if(MessageBox.Show("接続元  "+ip+"\n\n上記のアドレスのPCから登録を申し込みましたか？\n心当たりがない場合は「いいえ」を選んでください。","Strata Chat の登録",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2,MessageBoxOptions.DefaultDesktopOnly)!=DialogResult.Yes)return;
#endif
            if(DateTime.UtcNow>=expires)return;
            var next=Utf.GetBytes(RandomHex());
            tls.Write(next,0,next.Length);tls.Flush();
            if(tls.ReadByte()!=2)return;
            lock(gate){
                if(cert!=null||DateTime.UtcNow>=expires)return;
                if(registration==4)File.Delete(Store);else File.WriteAllBytes(Store,ProtectedData.Protect(next,null,DataProtectionScope.CurrentUser));
                Key=next;pairedAddress=ip.ToString();
            }
            tls.WriteByte(3);tls.Flush();
        }
    }
#endif


    static string pairedAddress;
    static bool LocalIP(IPAddress ip){
        byte[] a=ip.GetAddressBytes();
        return a.Length==4 && (a[0]==127||a[0]==10||(a[0]==192&&a[1]==168)||(a[0]==172&&a[1]>=16&&a[1]<=31));
    }
    static void Discover(){
        try{
            using(var udp=new UdpClient(new IPEndPoint(IPAddress.Parse(Bind),49374))){
                while(true){
                    IPEndPoint src=new IPEndPoint(IPAddress.Any,0);
                    var data=udp.Receive(ref src);
                    if(!LocalIP(src.Address)||Utf.GetString(data)!="STRATA-CHAT-DISCOVER-1")continue;
                    var reply=Utf.GetBytes(Json.Serialize(new{service="StrataSwitch1",id=Identity,port=IPAddress.IsLoopback(src.Address)?HostPort:SharePort}));
                    udp.Send(reply,reply.Length,src);
                }
            }
        }catch(SocketException){} // Manual addressing remains available.
    }
    static void Firewall(){
        string exe=Application.ExecutablePath;
        if(exe.Contains("'")){MessageBox.Show("インストール先の名前を確認してください。");return;}
        string script="$ErrorActionPreference='Stop';";
        foreach(var rule in new[]{"TCP","UDP"}){
            string port=rule=="TCP"?"49375":"49374";
            script+="if(!(Get-NetFirewallRule -Name StrataRemote"+port+" -ErrorAction SilentlyContinue)){New-NetFirewallRule -Name StrataRemote"+port+" -DisplayName 'Strata Remote "+rule+"' -Direction Inbound -Action Allow -Profile Private -RemoteAddress LocalSubnet -Program '"+exe+"' -Protocol "+rule+" -LocalPort "+port+"};";
        }
        var pi=new System.Diagnostics.ProcessStartInfo("powershell.exe","-NoProfile -EncodedCommand "+Convert.ToBase64String(Encoding.Unicode.GetBytes(script))){UseShellExecute=true,Verb="runas",WindowStyle=System.Diagnostics.ProcessWindowStyle.Hidden};
        try{using(var p=System.Diagnostics.Process.Start(pi)){p.WaitForExit();MessageBox.Show(p.ExitCode==0?"プライベートネットワークの同一サブネットを許可しました。":"設定を確認してください。");}}
        catch(Exception){MessageBox.Show("許可設定を中止しました。");}
    }
#endif
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=16777216};
    static readonly UTF8Encoding Utf=new UTF8Encoding(false);
    static volatile byte[] Key;
    static string RandomHex(){
        byte[] bytes=new byte[16];
        using(var rng=RandomNumberGenerator.Create())rng.GetBytes(bytes);
        return BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();
    }
    static string Sign(string text,byte[] secret){
        using(var mac=new HMACSHA256(secret))return Convert.ToBase64String(mac.ComputeHash(Utf.GetBytes(text)));
    }
    static bool Equal(string a,string b){
        if(a.Length!=b.Length)return false;
        int diff=0;
        for(int i=0;i<a.Length;i++)diff|=a[i]^b[i];
        return diff==0;
    }
    // Remember the settings of the active instance before switching away.
    // The engine may report a smaller effective context than the installed preset.
    static readonly Dictionary<string,Dictionary<string,object>> reference=new Dictionary<string,Dictionary<string,object>>();
    static string pending, lastRemote;
    static string pendingPicture;
    static object Field(Dictionary<string,object> row,string key){
        object value;
        return row!=null&&row.TryGetValue(key,out value)?value:null;
    }
    static Dictionary<string,object> Map(object obj){return obj as Dictionary<string,object>;}
    static IEnumerable<Dictionary<string,object>> Rows(object obj){
        foreach(var item in obj as object[]??new object[0])if(Map(item)!=null)yield return Map(item);
    }
    static Dictionary<string,object> QwenBuilds(Dictionary<string,object> state){
        var builds=new Dictionary<string,object>();
        foreach(var family in Rows(Field(Map(Field(state,"catalog")),"families")))
            foreach(var size in Rows(Field(family,"sizes"))){
                var id=Field(size,"id") as string;
                var q=Map(Field(size,"qwen4"));
                if(id!=null&&q!=null)builds[id]=q;
            }
        return builds;
    }
    static string Profile(Dictionary<string,object> row){
        string value=Field(row,"resourceProfile") as string;
        return value=="work"||value=="performance"?value:null;
    }
    static string Vision(Dictionary<string,object> row){
        if(object.Equals(Field(row,"visionEnabled"),false))return "no";
        if(object.Equals(Field(row,"visionPrepared"),false))return null;
        string device=Field(row,"visionDevice") as string;
        if(device=="cpu"||device=="gpu"||device=="yes")return device;
        return object.Equals(Field(row,"visionEnabled"),true)?"yes":null;
    }
    static dynamic Local(Dictionary<string,object> args,string release=null){
        bool load=args!=null;
        var req=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+HostPort+"/api/native"+(load?"/operations":release!=null?"/instances/"+release+"/unload":""));
        req.Proxy=null;req.AllowAutoRedirect=false;req.Timeout=15000;req.ReadWriteTimeout=15000;
        if(release!=null){req.Method="POST";req.ContentLength=0;}
        if(load){
            byte[] body=Utf.GetBytes(Json.Serialize(new{kind="load",args=args}));
            req.Method="POST";req.ContentType="application/json";req.ContentLength=body.Length;
            using(var output=req.GetRequestStream())output.Write(body,0,body.Length);
        }
        using(var response=req.GetResponse())
        using(var reader=new StreamReader(response.GetResponseStream(),Utf))
            return Json.DeserializeObject(reader.ReadToEnd());
    }
    static object Run(string command){
        dynamic state=Local(null);
        var builds=QwenBuilds((Dictionary<string,object>)state);
        var drafting=new Dictionary<string,object>();
        var images=new Dictionary<string,object>();
        var requests=new Dictionary<string,string[]>();
        var names=new List<string>();
        var installed=new Dictionary<string,Dictionary<string,object>>();
        foreach(Dictionary<string,object> m in state["installed"]["models"]){
            string id=m["model"] as string;
            if(!object.Equals(m["ready"],true)||String.IsNullOrEmpty(id)||installed.ContainsKey(id))continue;
            installed[id]=m;
            names.Add(id);
            if(!builds.ContainsKey(id))continue;
            var q=Map(builds[id]);
            if(object.Equals(Field(q,"engine_exists"),false))continue;
            if(!object.Equals(Field(q,"vision_ready"),false))
                images[id]=new{enabled=Vision(m)!=null&&Vision(m)!="no",prepared=Field(m,"visionPrepared")};
            string current=Field(m,"lingMtp") as string;
            var modes=new List<string>{"auto","on","off"};
            if(object.Equals(Field(q,"dflash2_ready"),true))modes.Insert(2,"dflash2");
            var choices=new Dictionary<string,string>();
            foreach(string mode in modes){
                // Opaque load IDs use the existing signed load protocol. Recheck capabilities on every request.
                string token="@q4/"+mode+"/"+id;
                choices[mode]=token;
                requests[token]=new[]{id,mode};
            }
            drafting[id]=new{current=current,choices=choices};
        }
        bool busy=false;
        var live=new List<string>();
        var ids=new Dictionary<string,string>();
        var actual=new Dictionary<string,object>();
        foreach(dynamic j in state["jobs"])if(j["state"]=="running")busy=true;
        foreach(Dictionary<string,object> i in state["instances"]){
            if(!object.Equals(i["status"],"ready"))busy=true;
            if(!object.Equals(i["status"],"ready"))continue;
            string id=(string)i["model"];
            live.Add(id);
            if(!installed.ContainsKey(id))continue;
            var m=installed[id];
            string instance=Field(i,"id") as string;
            if(instance!=null)ids[id]=instance;
            string profile=Profile(i)??Profile(m)??"work";
            string vision=Vision(m);
            if(object.Equals(Field(i,"vision"),false))vision="no";
            else if(object.Equals(Field(i,"vision"),true)&&(vision==null||vision=="no"))vision="yes";
            var settings=new Dictionary<string,object>{
                {"profile",profile},{"context",Field(i,"context")??Field(m,"context")},
                {"vision",vision},{"parallel",Field(i,"parallel")}
            };
            actual[id]=settings;
            if(pending==id&&!busy){
                lastRemote=instance;
                if(pendingPicture!=null&&reference.ContainsKey(id))reference[id]["vision"]=vision;
                pending=null;pendingPicture=null;
            }
            if(instance!=null&&instance!=lastRemote&&!busy)reference[id]=settings;
        }
        if(command=="list")return new{models=names,live=live,busy=busy,instances=ids,actual=actual,reference=reference,drafting=drafting,images=images};
        if(command.StartsWith("unload:",StringComparison.Ordinal)){
            string instance=command.Substring(7);
            if(busy||live.Count!=1||!ids.ContainsKey(live[0])||ids[live[0]]!=instance||
               !System.Text.RegularExpressions.Regex.IsMatch(instance,@"\A[a-z0-9-]+\z"))
                return new{error="処理中、複数起動中、または読み込み状態が変わりました。一覧を更新してください。"};
            Local(null,instance);
            pending=null;pendingPicture=null;
            return new{accepted=true};
        }
        string target=command.StartsWith("load:")?command.Substring(5):"";
        string picture=null;
        if(target.StartsWith("@image/on/")||target.StartsWith("@image/off/")){
            picture=target.StartsWith("@image/on/")?"yes":"no";
            target=target.Substring(picture=="yes"?10:11);
        }
        string draft=null;
        string[] choice;
        if(requests.TryGetValue(target,out choice)){target=choice[0];draft=choice[1];}
        else if(target.StartsWith("@q4/"))return new{error="このモデルでは指定した先読みを利用できません。一覧を更新してください。"};
        if(!names.Contains(target)||busy||live.Count>1)return new{error="未準備のモデル、処理中、または複数モデルが起動中です。"};
        if(picture!=null&&!images.ContainsKey(target))return new{error="このモデルでは画像の設定を変更できません。"};
        if(!live.Contains(target)||draft!=null||picture!=null){
            var row=installed[target];
            Dictionary<string,object> saved;
            reference.TryGetValue(target,out saved);
            string profile=saved==null?Profile(row)??"work":(string)saved["profile"];
            string vision=saved==null?Vision(row):saved["vision"] as string;
            if(picture!=null)vision=picture;
            var args=new Dictionary<string,object>{{"model",target},{"multiple",false},{"resourceProfile",profile}};
            var values=new Dictionary<string,object>();
            if(draft!=null){
                values["q4_mtp"]=draft;
                args["retrySafer"]=false;
                if(draft=="dflash2"||draft=="on")args["downloadDrafter"]=true;
            }
            if(vision!=null)args["vision"]=vision;
            if(saved!=null){
                // Refuse a fallback that silently changes the memory budget or parallelism.
                args["retrySafer"]=false;
                int slots=Convert.ToInt32(saved["parallel"]);
                if(slots>=1&&slots<=8)values["parallel"]=slots;
                if(saved["context"]!=null&&Field(row,"context")!=null&&
                    Convert.ToInt64(saved["context"])>Convert.ToInt64(row["context"]))
                    return new{error="保存されたコンテキストが前回の読み込み時より小さくなっています。Strata本体で対象モデルを読み込み直してください。"};
            }
            if(values.Count>0)args["values"]=values;
            Local(args);
            pending=target;pendingPicture=picture;
        }
        return new{accepted=true};
    }
    static void Serve(TcpClient client){
        var ip=((IPEndPoint)client.Client.RemoteEndPoint).Address;
#if TEST
        if(ip.ToString()!=Peer)return;
#else
        if(!LocalIP(ip))return;
#endif
        client.ReceiveTimeout=4000;client.SendTimeout=4000;
        using(var stream=client.GetStream()){
            string nonce=RandomHex();
            var writer=new StreamWriter(stream,Utf){NewLine="\n",AutoFlush=true};
            writer.WriteLine(nonce);
            var line=new StringBuilder();
            while(line.Length<2048){
                int b=stream.ReadByte();if(b<0)return;
                if(b==10)break;
                line.Append((char)b);
            }
#if !TEST
            if(line.ToString()=="PAIR-TLS"){Register(stream,ip);return;}
#endif
            string[] parts=line.ToString().Split(' ');
            if(parts.Length!=2)return;
            string msg="req:"+nonce+":"+parts[1];
            byte[] secret=Key;
            if(secret==null||!Equal(parts[0],Sign(msg,secret)))return;
            object reply;
            try{reply=Run(Utf.GetString(Convert.FromBase64String(parts[1])));}
            catch(WebException){reply=new{error="Strataが応答しないか、操作を拒否しました。起動状態と処理中のリクエストを確認してください。"};}
            catch(Exception){reply=new{error="このStrataのモデル情報を確認できません。バージョンをご確認ください。"};}
            string data=Convert.ToBase64String(Utf.GetBytes(Json.Serialize(reply)));
            writer.WriteLine(Sign("res:"+nonce+":"+data,secret)+" "+data);
        }
    }
    static void Listen(TcpListener listener){
        while(true){
            try{using(var client=listener.AcceptTcpClient())Serve(client);}
            catch(SocketException){if(!listener.Server.IsBound)return;}
            catch(Exception){}
        }
    }
#if TEST
    static void Main(){
        Key=Utf.GetBytes(Console.ReadLine());
        var s=new TcpListener(IPAddress.Parse(Bind),Port);s.Start();
        Console.WriteLine("ready");Listen(s);
    }
#else
#if PAIR_TEST
    static void Main(){
        Store=Console.ReadLine();Console.WriteLine(Issue());
        Identity=RandomHex();expires=DateTime.UtcNow.AddMinutes(5);
        var s=new TcpListener(IPAddress.Parse(Bind),Port);s.Start();
        new System.Threading.Thread(Discover){IsBackground=true}.Start();
        Console.WriteLine("ready");Listen(s);
    }
#else
    [STAThread] static void Main(string[] args){
        Application.EnableVisualStyles();
        bool first;
        using(var instance=new System.Threading.Mutex(true,@"Local\StrataModelSwitchRemoteDigits",out first)){
        if(!first){MessageBox.Show("起動済みです。通知領域のアイコンをクリックしてください。");return;}
        try{
            string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"StrataModelSwitchRemote");
            Directory.CreateDirectory(dir);
            Store=Path.Combine(dir,"pair.dat");
            if(File.Exists(Store))Key=ProtectedData.Unprotect(File.ReadAllBytes(Store),null,DataProtectionScope.CurrentUser);
            string idFile=Path.Combine(dir,"device.id"),settings=Path.Combine(dir,"ports.txt");
            if(!File.Exists(idFile))File.WriteAllText(idFile,RandomHex());
            Identity=File.ReadAllText(idFile);
            if(File.Exists(settings)){
                var ports=File.ReadAllLines(settings);
                HostPort=Int32.Parse(ports[0]);SharePort=Int32.Parse(ports[1]);
            }
            var listener=new TcpListener(IPAddress.Parse(Bind),Port);
            listener.Start();
            new System.Threading.Thread(()=>Listen(listener)){IsBackground=true}.Start();
            new System.Threading.Thread(Discover){IsBackground=true}.Start();
            var form=new Form{Text="Strata Model Switch  •  リモート操作",ClientSize=new Size(570,538),StartPosition=FormStartPosition.CenterScreen,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog,Font=new Font("Yu Gothic UI",10)};
            var ips=new List<string>();
            foreach(var ip in Dns.GetHostAddresses(Dns.GetHostName()))if(LocalIP(ip)&&!IPAddress.IsLoopback(ip))ips.Add(ip.ToString());
            var state=new Label{Left=18,Top=46,Width=535,Height=26};
            var code=new TextBox{Left=18,Top=163,Width=241,ReadOnly=true,Font=new Font("Consolas",14)};
            var renew=new Button{Text="登録コードを発行（5分間）",Left=288,Top=161,Width=218,Height=34};
            var allow=new Button{Text="LAN通信を許可（管理者）",Left=316,Top=292,Width=233,Height=34};
            var guide=new Label{Left=18,Top=76,Width=534,Height=83,Text="① このPCで「登録コードを発行」を押します。\r\n② メインPCの Strata Chat で「接続先」→「Strata のリモート操作」\r\n③ 「番号を表示」を押し、同じ番号なら登録します。入力は不要です。\r\n④ このPCに確認が出たら、接続元を確認して「はい」を押します。"};
            var remaining=new Label{Left=18,Top=204,Width=535,Height=25};
            form.Controls.AddRange(new Control[]{guide,remaining,
                new Label{Left=18,Top=231,Width=535,Height=53,Text="5分で切れるのは未使用の番号だけです。保存すれば次回の登録は不要です。\r\nモデルを切り替えるときはこのアプリを起動しておいてください。"},
                new Label{Left=18,Top=288,Width=296,Height=58,Text="別のPCから接続できない場合のみ →\r\n許可済みなら毎回押す必要はありません。"},
                new Label{Left=18,Top=338,Width=535,Text="Strata の配信ポート（通常は変更不要）"}});
            allow.Click+=(s,e)=>Firewall();
            renew.Click+=(s,e)=>{try{code.Text=Issue();}catch(Exception error){MessageBox.Show(error.Message);}};
            var local=new NumericUpDown{Left=125,Top=363,Width=92,Maximum=65535,Minimum=1,Value=HostPort};
            var lan=new NumericUpDown{Left=330,Top=363,Width=92,Maximum=65535,Minimum=1,Value=SharePort};
            EventHandler save=(s,e)=>{HostPort=(int)local.Value;SharePort=(int)lan.Value;File.WriteAllLines(settings,new[]{HostPort.ToString(),SharePort.ToString()});};
            local.ValueChanged+=save;lan.ValueChanged+=save;
            var native=new Label{Left=18,Top=399,Width=460,Text="Strata を確認中…"};
            var timer=new Timer{Interval=1000};
            int tick=0;bool checking=false;
            timer.Tick+=(s,e)=>{
                int seconds=(int)Math.Ceiling((expires-DateTime.UtcNow).TotalSeconds);
                if(cert==null||seconds<=0){
                    code.Clear();
                    remaining.Text=cert!=null?"期限切れです。登録が必要なら再発行してください。":"";
                }else remaining.Text=String.Format("登録期限まで {0}:{1:00}　　1回限り・他人に伝えないでください",seconds/60,seconds%60);
                state.Text=Key==null?"未登録　｜　Strata のモデル切り替え専用です。LM Studio には不要です。":"登録済み "+pairedAddress+(File.Exists(Store)?"　保存済み・再登録は不要です。":"　今回のみ・終了後は再登録してください。")+"";
                if(tick++%10==0&&!checking){
                    checking=true;
                    System.Threading.Tasks.Task.Run(()=>{
                        string result;
                        try{var info=Map(Local(null));result=info.ContainsKey("installed")?"Strata 接続済み · 端末 "+Identity.Substring(0,8):"モデル管理APIの形式が異なります";}
                        catch{result="Strata の起動とローカルポートを確認してください";}
                        if(!form.IsDisposed)form.BeginInvoke(new Action(()=>{native.Text=result;checking=false;}));
                    });
                }
            };
            timer.Start();
            form.Controls.AddRange(new Control[]{new Label{Left=18,Top=14,Width=534,Text="LAN  "+String.Join("  /  ",ips),AutoEllipsis=true},state,code,renew,allow,local,lan,native,new Label{Left=18,Top=364,Width=100,Text="ローカルポート"},new Label{Left=241,Top=364,Width=84,Text="共有ポート"}});
            const string run=@"Software\Microsoft\Windows\CurrentVersion\Run", name="StrataModelSwitchRemote";
            var auto=new CheckBox{Left=18,Top=434,Width=400,Text="Windowsへのサインイン時に自動起動する"};
            using(var k=Registry.CurrentUser.OpenSubKey(run))auto.Checked=k!=null&&String.Equals(k.GetValue(name) as string,"\""+Application.ExecutablePath+"\" /tray",StringComparison.OrdinalIgnoreCase);
            auto.CheckedChanged+=(s,e)=>{
                using(var k=Registry.CurrentUser.CreateSubKey(run)){
                    if(auto.Checked)k.SetValue(name,"\""+Application.ExecutablePath+"\" /tray");
                    else k.DeleteValue(name,false);
                }
            };
            var hide=new Button{Left=18,Top=480,Width=190,Height=30,Text="通知領域に格納"};
            hide.Click+=(s,e)=>form.Hide();
            var exit=new Button{Left=310,Top=480,Width=110,Height=30,Text="終了"};
            exit.Click+=(s,e)=>form.Close();
            form.Controls.AddRange(new Control[]{auto,hide,exit});
            using(var tray=new NotifyIcon{Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),Text=form.Text,Visible=true}){
                tray.Click+=(s,e)=>{form.Show();form.WindowState=FormWindowState.Normal;form.Activate();};
                if(args.Length>0&&args[0]=="/tray")form.Shown+=(s,e)=>form.Hide();
                Application.Run(form);
            }
        }catch(SocketException e){
            MessageBox.Show(e.SocketErrorCode==SocketError.AddressAlreadyInUse?
                "ポート "+Port+" はすでに使用中です。更新版を起動済みの場合は、この画面を閉じてください。Strata Chat のモデル画面で接続状態を確認できます。":
                "補助アプリの待ち受けを開始できません。\\n"+e.Message,"Strata モデル切り替え");
        }catch(Exception e){MessageBox.Show(e.Message,"Strata モデル切り替え");}
        }
    }
#endif
#endif
}
