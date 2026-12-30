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
            var c=req.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1),DateTimeOffset.UtcNow.AddHours(24).AddMinutes(1));
            c=new X509Certificate2(c.Export(X509ContentType.Pfx));using(var hash=SHA256.Create()){
                var bytes=hash.ComputeHash(c.RawData);
                var digits=(BitConverter.ToUInt64(bytes,0)%1000000000000UL).ToString("D12");
                lock(gate){cert=c;expires=DateTime.UtcNow.AddHours(24);}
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
    static string pendingPicture, pendingJob;
    static object Field(Dictionary<string,object> row,string key){
        object value;
        return row!=null&&row.TryGetValue(key,out value)?value:null;
    }
    static Dictionary<string,object> Map(object obj){return obj as Dictionary<string,object>;}
    static IEnumerable<Dictionary<string,object>> Rows(object obj){
        foreach(var item in obj as object[]??new object[0])if(Map(item)!=null)yield return Map(item);
    }
    static Dictionary<string,object> QwenBuilds(Dictionary<string,object> state,Dictionary<string,string> readers){
        var builds=new Dictionary<string,object>();
        foreach(var family in Rows(Field(Map(Field(state,"catalog")),"families")))
            foreach(var size in Rows(Field(family,"sizes"))){
                var id=Field(size,"id") as string;
                var q=Map(Field(size,"qwen4"));
                if(id==null)continue;
                if(q!=null)builds[id]=q;
                else if(object.Equals(Field(size,"images")??Field(family,"images"),true))
                    readers[id]=Field(size,"images_reader") as string;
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
    // A Qwen4 GGUF without a vision section needs the same preparation as Strata's Models screen.
    // Only use a catalog entry matching the already-installed model. Never accept paths from the client.
    static string PrepareBuild(Dictionary<string,object> state,Dictionary<string,object> row,string id){
        if(!object.Equals(Field(row,"visionPrepared"),false)||object.Equals(Field(row,"custom"),true))return null;
        const string family="qwen4-35b-a3b";
        foreach(var f in Rows(Field(Map(Field(state,"catalog")),"families"))){
            if(!object.Equals(Field(f,"family"),family))continue;
            foreach(var size in Rows(Field(f,"sizes"))){
                if(!object.Equals(Field(size,"id"),id)||object.Equals(Field(size,"images"),false))continue;
                string build=Field(size,"model") as string;
                if(String.IsNullOrEmpty(build)||id!=family+"-"+build.ToLowerInvariant())continue;
                if(build=="compact"||build=="balanced"||build=="ultra")continue;
                return build;
            }
        }
        return null;
    }
    static Dictionary<string,object> PrepareArgs(Dictionary<string,object> row,string build,string profile,Dictionary<string,object> saved,string draft){
        var a=new Dictionary<string,object>{{"family","qwen4-35b-a3b"},{"model",build},{"loadAfter",true},
            {"vision","yes"},{"loadVision","yes"},{"resourceProfile",profile},{"multiple",false}};
        object context=Field(row,"context")??Field(saved,"context");
        if(context!=null&&Convert.ToInt64(context)>0){a["context"]=context;a["contextChosen"]=true;}
        if(Field(row,"kv") is string)a["kv"]=row["kv"];
        if(Field(row,"lowRamMode") is string)a["low_ram"]=row["lowRamMode"];
        if(Field(row,"q4Ple") is string)a["ple"]=row["q4Ple"];
        if(object.Equals(Field(row,"q4Loop"),"on"))a["loop"]="on";
        string mode=draft??(Field(row,"lingMtp") as string);
        if(mode=="dflash2")a["drafting"]=mode;
        if(mode=="on"||mode=="off")a["mtp"]=mode;
        return a;
    }
    sealed class SwitchFailure:Exception { public SwitchFailure(string message):base(message){} }
    static SwitchFailure Failure(string stage,int status,string code){
        string label=stage=="list"?"一覧取得":stage=="unload"?"解放":stage=="install"?"画像準備":"読み込み";
        string reason="別PCのStrataでモデルの状態を確認し、一覧を更新してください。";
        if(code=="own-window")reason="別PCのStrataが本体画面からの操作に限定されています。要求は送信していません。別PCのStrataで操作後、一覧を更新してください。";
        else if(code=="check-running"||status==423||status==409)reason="別PCで処理中または操作が競合しています。完了後に一覧を更新してください。";
        else if(status==403||status==401)reason="別PCのStrataが管理操作を拒否しました。別PCのStrata本体で操作し、一覧を更新してください。";
        else if(code=="timeout")reason="別PCのStrataが時間内に応答しませんでした。再操作の前に一覧を更新してください。";
        else if(code=="offline"||status==404)reason="別PCのStrataの起動とModel Switchの管理ポートを確認してください。";
        else if(code=="invalid-response")reason="別PCのStrataの応答形式と管理ポートを確認してください。";
#if !TEST && !PAIR_TEST
        Record("stage="+stage+" status="+(status==0?"-":status.ToString())+" code="+code);
#endif
        return new SwitchFailure(label+" ["+(status==0?"":"HTTP "+status+" ")+code+"] "+reason);
    }
    static string SafeCode(HttpWebResponse response){
        try{
            using(var reader=new StreamReader(response.GetResponseStream(),Utf)){
                var buffer=new char[4096];
                int n=reader.ReadBlock(buffer,0,buffer.Length);
                var data=Map(Json.DeserializeObject(new string(buffer,0,n)));
                var error=Field(data,"error");
                var code=(Field(data,"code")??Field(Map(error),"code")??error) as string;
                switch(code){
                    case "bad-token":case "bad-host":case "bad-site":case "bad-origin":case "check-running":return code;
                }
            }
        }catch(Exception){}
        return "rejected";
    }
    const string Build="20261230-R5";
    static string RegistrationId(){
        var key=Key;
        if(key==null)return "";
        using(var sha=SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(Utf.GetBytes("StrataPair-ID:"+Utf.GetString(key))),0,6).Replace("-","");
    }
    static bool OwnWindow(int port){
            {
                var req=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+port+"/api/health");
                req.Proxy=null;req.AllowAutoRedirect=false;req.Timeout=req.ReadWriteTimeout=3000;
                using(var res=(HttpWebResponse)req.GetResponse())
                using(var reader=new StreamReader(res.GetResponseStream(),Utf)){
                    var health=Map(Json.DeserializeObject(reader.ReadToEnd()));
                    var strict=Field(health,"ownWindow");

                    if(res.StatusCode!=HttpStatusCode.OK||!object.Equals(Field(health,"ok"),true)||
                         (health.ContainsKey("ownWindow")&&!(strict is bool)))throw new InvalidDataException();
                    return object.Equals(strict,true);
                }
            }
    }
    static string AccessMode(){
        try{return OwnWindow(HostPort)?"own-window":"standard";}
        catch(Exception){return "unknown";}
    }
    static dynamic Local(Dictionary<string,object> args,string release=null,bool prepare=false){
        string stage=release!=null?"unload":args==null?"list":prepare?"install":"load";
        bool checking=stage!="list";
        try{
            int port=HostPort;
            if(checking){
                try{if(OwnWindow(port)&&stage!="load")throw Failure(stage,0,"own-window");}
                catch(InvalidDataException){throw Failure(stage,0,"invalid-response");}
            }
            return SendNative(args,release,prepare,port);
        }catch(WebException e){
            using(var res=e.Response as HttpWebResponse){
                if(res!=null)throw Failure(stage,(int)res.StatusCode,SafeCode(res));
                throw Failure(stage,0,e.Status==WebExceptionStatus.Timeout?"timeout":"offline");
            }
        }catch(IOException){throw Failure(stage,0,"offline");}
        catch(ArgumentException){throw Failure(stage,0,"invalid-response");}
        catch(InvalidOperationException){throw Failure(stage,0,"invalid-response");}
    }
    static object SendNative(Dictionary<string,object> args,string release,bool prepare,int port){
        bool load=args!=null;
        var req=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+port+"/api/native"+(load?"/operations":release!=null?"/instances/"+release+"/unload":""));
        req.Proxy=null;req.AllowAutoRedirect=false;req.Timeout=15000;req.ReadWriteTimeout=15000;
        if(release!=null){req.Method="POST";req.ContentLength=0;}
        if(load){
            byte[] body=Utf.GetBytes(Json.Serialize(new{kind=prepare?"install":"load",args=args}));
            req.Method="POST";req.ContentType="application/json";req.ContentLength=body.Length;
            using(var output=req.GetRequestStream())output.Write(body,0,body.Length);
        }
        using(var response=(HttpWebResponse)req.GetResponse())
        using(var reader=new StreamReader(response.GetResponseStream(),Utf))
        {
            int status=(int)response.StatusCode;
            string stage=release!=null?"unload":load?(prepare?"install":"load"):"list";
            if(status>=300)throw Failure(stage,status,"redirect");
            string raw=reader.ReadToEnd();
            if(release!=null&&String.IsNullOrWhiteSpace(raw))return null;
            var result=Map(Json.DeserializeObject(raw));
            if(result==null)throw Failure(stage,status,"invalid-response");
            return result;
        }
    }
    static readonly object ownerLock=new object();
    static string ownerModel,ownerId,ownerJob,ownerError,ownerKey;
    static int ownerPort;
    static bool ownerWork;
    static string ControlDir(){
        var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Strata","components","control");
        try{
            string folder=Map(Json.DeserializeObject(File.ReadAllText(Path.Combine(root,"active.json"))))["folder"] as string;
            if(!System.Text.RegularExpressions.Regex.IsMatch(folder,@"^\d+\.\d+\.\d+[-a-zA-Z0-9.]*$"))return null;
            string dir=Path.Combine(root,folder);
            if(File.Exists(Path.Combine(dir,"python","python.exe"))&&File.Exists(Path.Combine(dir,"strata_control","management.py")))return dir;
        }catch(Exception){}
        string bundled=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Strata","control");
        return File.Exists(Path.Combine(bundled,"strata_control","management.py"))?bundled:null;
    }
    static void OwnerAction(string model,string stopId,string dir){
        bool start=stopId==null;
        if(!System.Text.RegularExpressions.Regex.IsMatch(model,@"\A[a-zA-Z0-9][a-zA-Z0-9._-]{0,155}\z"))throw new ArgumentException();
        ownerJob=RandomHex();ownerWork=true;ownerError=null;
        if(start)ownerKey=RandomHex()+RandomHex();
        System.Threading.ThreadPool.QueueUserWorkItem(delegate{
            string reason="Control起動失敗";
            try{
                var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Strata");
                var pi=new System.Diagnostics.ProcessStartInfo(Path.Combine(dir,"python","python.exe"),"-B -X utf8 - "+model+(start?" start":" stop "+stopId));
                pi.WorkingDirectory=dir;pi.UseShellExecute=false;pi.RedirectStandardInput=true;pi.RedirectStandardOutput=true;pi.RedirectStandardError=true;pi.CreateNoWindow=true;
                var env=pi.EnvironmentVariables;
                foreach(string k in new[]{"PYTHONHOME","PYTHONPATH","PYTHONSTARTUP","VIRTUAL_ENV"})env.Remove(k);
                env["STRATA_CONTROL_DIR"]=dir;env["STRATA_COMPONENTS_DIR"]=Path.Combine(root,"components");env["STRATA_SETTINGS_FILE"]=Path.Combine(root,"app-settings.json");
                env["PYTHONNOUSERSITE"]="1";env["STRATA_NO_ACQUIRE"]="1";env["STRATA_API_KEY"]=ownerKey;
                using(var p=System.Diagnostics.Process.Start(pi)){
                    p.BeginErrorReadLine();
                    using(var src=typeof(ModelSwitch).Assembly.GetManifestResourceStream("owner.py")){
                        src.CopyTo(p.StandardInput.BaseStream);p.StandardInput.Close();
                    }
                    string line=p.StandardOutput.ReadToEnd().Trim();p.WaitForExit();
                    var result=Map(new JavaScriptSerializer().DeserializeObject(line.Substring(line.LastIndexOf('\n')+1)));
                    if(p.ExitCode!=0){reason="Control "+Field(result,"reason")+" (step "+Field(result,"step")+")";throw new IOException();}
                    if(start){
                        string id=result["instance"] as string;
                        int port=Convert.ToInt32(result["port"]);
                        if(!System.Text.RegularExpressions.Regex.IsMatch(id,@"\A[0-9a-f]{32}\z")||port<1024||port>65535)throw new IOException();
                        lock(ownerLock){ownerModel=model;ownerId=id;ownerPort=port;}
                    }else lock(ownerLock){ownerModel=null;ownerId=null;ownerPort=0;ownerKey=null;}
                }
            }catch(Exception){lock(ownerLock){ownerError=reason;}}
            finally{lock(ownerLock){ownerWork=false;}}
        });
    }
    static HttpWebRequest OwnerRequest(string path){
        var req=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+ownerPort+path);
        req.Proxy=null;req.AllowAutoRedirect=false;req.Timeout=path=="/v1/models"?3500:300000;
        req.Headers["Authorization"]="Bearer "+ownerKey;
        return req;
    }
    static bool OwnerReady(){
        if(ownerPort==0||ownerWork)return false;
        try{
            using(var res=OwnerRequest("/v1/models").GetResponse())
            using(var sr=new StreamReader(res.GetResponseStream(),Utf)){
                foreach(var row in Rows(Map(Json.DeserializeObject(sr.ReadToEnd()))["data"]))
                    if(object.Equals(Field(Map(row),"id"),ownerModel))return true;
            }
        }catch(Exception){}
        return false;
    }
    // No caller-provided URL, HTTP headers or engine arguments are forwarded.
    static void Chat(NetworkStream stream,string nonce,byte[] secret,string digest){
        if(!OwnerReady())return;
        byte[] len=new byte[4];ReadBytes(stream,len);
        int n=IPAddress.NetworkToHostOrder(BitConverter.ToInt32(len,0));
        if(n<=0||n>8388608)return;
        byte[] body=new byte[n];ReadBytes(stream,body);
        using(var sha=SHA256.Create())if(!Equal(Convert.ToBase64String(sha.ComputeHash(body)),digest))return;
        var obj=Map(Json.DeserializeObject(Utf.GetString(body)));
        if(!object.Equals(Field(obj,"model"),ownerModel)||!obj.ContainsKey("messages"))return;
        var req=OwnerRequest("/v1/chat/completions");req.Method="POST";req.ContentType="application/json";req.ContentLength=n;
        using(var output=req.GetRequestStream())output.Write(body,0,n);
        HttpWebResponse res;
        try{res=(HttpWebResponse)req.GetResponse();}catch(WebException e){res=e.Response as HttpWebResponse;if(res==null)return;}
        using(res)using(var input=res.GetResponseStream()){
            var head=Utf.GetBytes("HTTP/1.1 "+(int)res.StatusCode+" Response\r\nConnection: close\r\nContent-Type: "+(res.ContentType.StartsWith("text/event-stream")?"text/event-stream":"application/json")+"\r\n\r\n");
            stream.Write(head,0,head.Length);input.CopyTo(stream);
        }
    }
    static void ReadBytes(Stream s,byte[] b){
        int off=0;while(off<b.Length){int n=s.Read(b,off,b.Length-off);if(n==0)throw new EndOfStreamException();off+=n;}
    }
    static object Run(string command){
        dynamic state=Local(null);
        var readers=new Dictionary<string,string>();
        var builds=QwenBuilds((Dictionary<string,object>)state,readers);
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
            if(!builds.ContainsKey(id)){
                if(readers.ContainsKey(id))images[id]=new{enabled=Vision(m)!=null&&Vision(m)!="no",
                    prepared=Field(m,"visionPrepared"),prepare=false,reader=readers[id]};
                continue;
            }
            var q=Map(builds[id]);
            if(object.Equals(Field(q,"engine_exists"),false))continue;
            if(!object.Equals(Field(q,"vision_ready"),false)&&!object.Equals(Field(q,"engine_images"),false)){
                string build=PrepareBuild((Dictionary<string,object>)state,m,id);
                images[id]=new{enabled=Vision(m)!=null&&Vision(m)!="no",prepared=Field(m,"visionPrepared"),prepare=build!=null};
            }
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
        bool busy=false,reading=false;
        var live=new List<string>();
        var ids=new Dictionary<string,string>();
        var actual=new Dictionary<string,object>();
        string operation=null;
        foreach(var j in Rows(state["jobs"])){
            string status=Field(j,"state") as string;
            if(status=="running")busy=true;
            if(pendingJob!=null&&object.Equals(Field(j,"id"),pendingJob)){
                if(status=="error"||status=="cancelled"||status=="canceled")operation="failed";
                else if(status=="running"||status=="done")operation=status;
            }
        }
        foreach(Dictionary<string,object> i in state["instances"]){
            string status=Field(i,"status") as string,phase=Field(i,"phase") as string;
            if(status=="stopped"||status=="failed"||status=="error"||status=="exited")continue;
            if(phase=="reading")reading=true;
            if(status!="ready"||(phase!=null&&phase!="idle"))busy=true;
            if(status!="ready")continue;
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
                if(operation!="failed"&&pendingPicture!=null&&reference.ContainsKey(id)&&vision!=null&&
                    (pendingPicture=="no")== (vision=="no"))reference[id]["vision"]=vision;
                pending=null;pendingPicture=null;
            }
            if(instance!=null&&instance!=lastRemote&&!busy)reference[id]=settings;
        }
        string access=AccessMode();
        lock(ownerLock){
            var dir=ControlDir();
            if((access=="own-window"&&live.Count==0&&dir!=null&&typeof(ModelSwitch).Assembly.GetManifestResourceInfo("owner.py")!=null)||ownerWork||ownerId!=null){
                bool ready=OwnerReady();
                if(ready){live.Add(ownerModel);ids[ownerModel]=ownerId;}
                if(command=="list")return new{switchBuild=Build,management="owner-local",relay=ready?ownerModel:null,models=names,live=live,busy=busy||ownerWork,reading=reading,instances=ids,actual=actual,reference=reference,drafting=new object(),images=new object(),visionSetup=0,operation=ownerWork?"running":ownerError!=null?"failed":ready?"done":null,operationId=ownerJob,controlError=ownerError};
                if(ownerWork||busy||dir==null)return new{error="Strata Controlの処理中です。"};
                if(ownerId!=null&&command=="unload:"+ownerId)OwnerAction(ownerModel,ownerId,dir);
                else if(command.StartsWith("load:")&&names.Contains(command.Substring(5))&&live.Count==0&&ownerId==null)
                    OwnerAction(command.Substring(5),null,dir);
                else return new{error="保存済みのモデルを確認してください。別のモデルは停止していません。"};
                return new{accepted=true,operationId=ownerJob};
            }
        }
        if(command=="list")return new{switchBuild=Build,management=access,models=names,live=live,busy=busy,reading=reading,instances=ids,actual=actual,reference=reference,drafting=drafting,images=images,visionSetup=1,operation=operation,operationId=pendingJob};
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
        const string setupPrefix="@image/prepare/";
        bool prepare=target.StartsWith(setupPrefix,StringComparison.Ordinal);
        if(prepare){picture="yes";target=target.Substring(setupPrefix.Length);}
        if(!prepare&&(target.StartsWith("@image/on/")||target.StartsWith("@image/off/"))){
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
            if(prepare){
                string build=PrepareBuild((Dictionary<string,object>)state,row,target);
                if(build==null||live.Count>0&&!live.Contains(target))return new{error="画像の準備条件が変わりました。配信中のモデルと画像設定を再確認してください。"};
                args=PrepareArgs(row,build,profile,saved,draft);
            }
            if(live.Count>0&&AccessMode()=="own-window")throw Failure("load",0,"own-window");
            var job=Map((object)Local(args,null,prepare));
            pendingJob=Field(job,"id") as string;
            pending=target;pendingPicture=picture;
            return new{accepted=true,operationId=pendingJob};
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
            string command=Utf.GetString(Convert.FromBase64String(parts[1]));
            if(command.StartsWith("relay:")){
                writer.WriteLine(Sign("ready:"+nonce+":"+command,secret));
                Chat(stream,nonce,secret,command.Substring(6));return;
            }
            try{reply=Run(command);}
            catch(SwitchFailure e){reply=new{error=e.Message};}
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
        Identity=RandomHex();expires=DateTime.UtcNow.AddHours(24);
        var s=new TcpListener(IPAddress.Parse(Bind),Port);s.Start();
        new System.Threading.Thread(Discover){IsBackground=true}.Start();
        Console.WriteLine("ready");Listen(s);
    }
#else
    const string RunPath=@"Software\Microsoft\Windows\CurrentVersion\Run";
    const string RunName="StrataModelSwitchRemote";
    static string StartupFolder {get{return Environment.GetFolderPath(Environment.SpecialFolder.Startup);}}
    static string StartupLink {get{return Path.Combine(StartupFolder,"Strata Model Switch.lnk");}}
    static string ReadRun(){
        using(var k=Registry.CurrentUser.OpenSubKey(RunPath))
            return k==null?null:k.GetValue(RunName) as string;
    }
    // Explorer's flags are a diagnostic hint only. Only Windows changes approval.
    static bool? StartupApproval(string group,string name){
        try{
            using(var k=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\"+group)){
                return ApprovalFlag(k==null?null:k.GetValue(name) as byte[]);
            }
        }catch(UnauthorizedAccessException){}catch(System.Security.SecurityException){}catch(IOException){}
        return null;
    }
    static bool? ApprovalFlag(byte[] data){
        if(data==null||data.Length!=12)return null;
        switch(BitConverter.ToUInt32(data,0)){
            case 2:case 6:return true;
            case 3:case 7:return false;
            default:return null;
        }
    }
    static void OpenStartupSettings(){
        try{System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("ms-settings:startupapps"){UseShellExecute=true});}
        catch{MessageBox.Show("Windows の「設定 → アプリ → スタートアップ」を開いてください。");}
    }
    static bool SamePath(string path){
        return String.Equals(path,Application.ExecutablePath,StringComparison.OrdinalIgnoreCase);
    }
    static bool SameCommand(string command){
        return String.Equals(command,"\""+Application.ExecutablePath+"\" /tray",StringComparison.OrdinalIgnoreCase);
    }
    static dynamic Link(){
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
        return shell.CreateShortcut(StartupLink);
    }
    static string LinkTarget(){
        if(!File.Exists(StartupLink))return null;
        dynamic link=Link();
        if(link.Arguments!="/tray"||link.Description!="Strata Model Switch - sign in")
            throw new IOException("同名の別のショートカットがあります。登録先を確認してください。");
        return (string)link.TargetPath;
    }
    const string TaskMarker="Strata Model Switch - sign in after 30 seconds";
    static string UserSid {get{using(var user=System.Security.Principal.WindowsIdentity.GetCurrent())return user.User.Value;}}
    static string TaskName {get{return "StrataModelSwitch-LAN-"+UserSid;}}
    static dynamic Scheduler(){
        dynamic service=Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service",true));
        service.Connect();
        return service;
    }
    static dynamic NewDefinition(dynamic service){
        dynamic def=service.NewTask(0);
        def.RegistrationInfo.Description=TaskMarker;
        def.Principal.UserId=UserSid;
        def.Principal.LogonType=3; // TASK_LOGON_INTERACTIVE_TOKEN
        def.Principal.RunLevel=0;
        def.Settings.DisallowStartIfOnBatteries=false;
        def.Settings.StopIfGoingOnBatteries=false;
        def.Settings.ExecutionTimeLimit="PT0S";
        def.Settings.MultipleInstances=2; // IgnoreNew
        dynamic trigger=def.Triggers.Create(9); // TASK_TRIGGER_LOGON
        trigger.UserId=UserSid;
        trigger.Delay="PT30S";
        dynamic action=def.Actions.Create(0);
        action.Path=Application.ExecutablePath;
        action.Arguments="/tray /delayed";
        action.WorkingDirectory=Path.GetDirectoryName(Application.ExecutablePath);
        return def;
    }
    enum DelayState { Absent, Enabled, Disabled, Moved, Unknown }
    static bool IsCurrentUser(string id){
        if(String.IsNullOrWhiteSpace(id))return false;
        if(String.Equals(id,UserSid,StringComparison.OrdinalIgnoreCase))return true;
        // Task Scheduler can return a local name, DOMAIN\\name, or a SID.
        try{
            var account=new System.Security.Principal.NTAccount(id);
            return account.Translate(typeof(System.Security.Principal.SecurityIdentifier)).Value==UserSid;
        }catch(System.Security.Principal.IdentityNotMappedException){return false;}
    }
    static DelayState InspectTask(dynamic task){
        dynamic def=task.Definition;
        if(def.RegistrationInfo.Description!=TaskMarker || def.Actions.Count!=1 || def.Triggers.Count!=1
           || def.Actions[1].Type!=0 || def.Actions[1].Arguments!="/tray /delayed"
           || def.Triggers[1].Type!=9 || !IsCurrentUser((string)def.Triggers[1].UserId)
           || !IsCurrentUser((string)def.Principal.UserId) || def.Principal.LogonType!=3 || def.Principal.RunLevel!=0)
            throw new IOException("同名の別のタスクがあります。Windows のタスク スケジューラを確認してください。");
        if(!SamePath((string)def.Actions[1].Path))return DelayState.Moved;
        return task.Enabled && def.Triggers[1].Enabled && def.Triggers[1].Delay=="PT30S"
            ?DelayState.Enabled:DelayState.Disabled;
    }
    static DelayState ReadDelay(){
        dynamic root=Scheduler().GetFolder("\\");
        try{return InspectTask(root.GetTask(TaskName));}
        catch(Exception ex){
            if(ex.HResult==unchecked((int)0x80070002))return DelayState.Absent;
            throw;
        }
    }
    static void RegisterDelay(bool replace){
        string path=Application.ExecutablePath;
        if(path.StartsWith(@"\\")||new DriveInfo(Path.GetPathRoot(path)).DriveType==DriveType.Network)
            throw new IOException("内蔵ドライブにコピーしてから登録してください。");
        dynamic service=Scheduler(),root=service.GetFolder("\\");
        root.RegisterTaskDefinition(TaskName,NewDefinition(service),replace?4:2,UserSid,null,3,null);
        if(ReadDelay()!=DelayState.Enabled)
            throw new IOException("30秒後の起動を確認できません。以前の登録は残しました。");
    }
    static void RemoveDelay(bool moved){
        var state=ReadDelay();
        if(state==DelayState.Enabled||state==DelayState.Disabled||(moved&&state==DelayState.Moved))
            Scheduler().GetFolder("\\").DeleteTask(TaskName,0);
    }
    static void ChangeStartup(bool enable,bool delayed){
        string value=ReadRun(),target=LinkTarget();
        DelayState task;
        try{task=ReadDelay();}
        catch{
            if(delayed||(!enable&&!SamePath(target)&&!SameCommand(value)))throw;
            task=DelayState.Unknown;
        }
        bool localTask=task==DelayState.Enabled||task==DelayState.Disabled;
        if(enable && ((target!=null&&!SamePath(target))||(value!=null&&!SameCommand(value))||task==DelayState.Moved)){
            if(MessageBox.Show("別の場所の自動起動登録をこのファイルに変更しますか？\r\n"+Application.ExecutablePath,
                "自動起動の変更",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)return;
        }
        if(enable && delayed){
            RegisterDelay(task!=DelayState.Absent);
            if(target!=null&&target==LinkTarget())File.Delete(StartupLink);
        }else if(enable){
            if(String.IsNullOrEmpty(StartupFolder))throw new IOException("スタートアップフォルダーが見つかりません。");
            Directory.CreateDirectory(StartupFolder);
            dynamic link=Link();
            link.TargetPath=Application.ExecutablePath;
            link.Arguments="/tray";
            link.WorkingDirectory=Path.GetDirectoryName(Application.ExecutablePath);
            link.Description="Strata Model Switch - sign in";
            link.Save();
            if(!SamePath(LinkTarget()))throw new IOException("登録先のパスを確認できませんでした。");
        }else if(SamePath(target))File.Delete(StartupLink);
        if(!delayed&&(localTask||(enable&&task==DelayState.Moved)))RemoveDelay(enable);
        // Remove the legacy Run value only after verifying the replacement.
        if(value!=null&&(enable||SameCommand(value))){
            using(var k=Registry.CurrentUser.OpenSubKey(RunPath,true)){
                if(k!=null&&String.Equals(k.GetValue(RunName) as string,value,StringComparison.Ordinal))
                    k.DeleteValue(RunName,false);
            }
        }
        if(SamePath(LinkTarget())!=(enable&&!delayed)||SameCommand(ReadRun())||
            (enable&&delayed&&ReadDelay()!=DelayState.Enabled))
            throw new IOException("自動起動の設定を確認できません。登録先と Windows のスタートアップを確認してください。");
    }
    static string Addresses(){
        try{
            var ips=new List<string>();
            foreach(var ip in Dns.GetHostAddresses(Dns.GetHostName()))
                if(LocalIP(ip)&&!IPAddress.IsLoopback(ip))ips.Add(ip.ToString());
            if(ips.Count>0)return "LAN  "+String.Join("  /  ",ips);
        }catch(SocketException){}
        return "LAN 接続を待っています（自動で再確認します）";
    }
    static string runtimeLog;
    static readonly object logLock=new object();
    static void Record(string message){
        if(runtimeLog==null)return;
        try{
            lock(logLock){
                if(File.Exists(runtimeLog)&&new FileInfo(runtimeLog).Length>131072){
                    File.Copy(runtimeLog,runtimeLog+".previous",true);
                    File.WriteAllText(runtimeLog,"");
                }
                File.AppendAllText(runtimeLog,DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")+"  "+message+Environment.NewLine);
            }
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    static string startupLog;
    static void RecordStartup(string result){
        if(startupLog==null)return;
        try{File.WriteAllText(startupLog,DateTime.Now.ToString("yyyy/MM/dd HH:mm:ss")+"　"+result);}
        catch(IOException){}catch(UnauthorizedAccessException){}
    }
    static string LastStartup(string dir){
        try{
            string path=Path.Combine(dir,"last-autostart.txt");
            if(File.Exists(path))return "前回の自動起動　"+File.ReadAllText(path);
        }catch(IOException){}catch(UnauthorizedAccessException){}
        return "この版での自動起動記録はまだありません。";
    }
    [STAThread] static void Main(string[] args){
        bool fromStartup=args.Length>0&&String.Equals(args[0],"/tray",StringComparison.OrdinalIgnoreCase);
        bool delayedRun=fromStartup&&args.Length>1&&args[1]=="/delayed";
        Application.EnableVisualStyles();
        bool first;
        using(var instance=new System.Threading.Mutex(true,@"Local\StrataModelSwitchRemoteDigits",out first)){
        if(!first){
            if(!fromStartup)MessageBox.Show("すでに別の Model Switch が動いているため、この版は起動しませんでした。通知領域で動作中の版を確認してください。");
            else{
                runtimeLog=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"StrataModelSwitchRemote","lifecycle.log");
                Record(delayedRun?"自動起動（30秒後）・起動済みのため省略":"自動起動・起動済みのため省略");
            }
            return;
        }
        try{
            string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"StrataModelSwitchRemote");
            Directory.CreateDirectory(dir);
            runtimeLog=Path.Combine(dir,"lifecycle.log");
            AppDomain.CurrentDomain.UnhandledException+=(s,e)=>Record("異常終了 "+e.ExceptionObject.GetType().Name);
            Record(delayedRun?"自動起動（30秒後）":fromStartup?"自動起動":"手動起動");
            if(fromStartup)startupLog=Path.Combine(dir,"last-autostart.txt");
            RecordStartup("開始・保存設定を確認中");
            Store=Path.Combine(dir,"pair.dat");
            if(File.Exists(Store))Key=ProtectedData.Unprotect(File.ReadAllBytes(Store),null,DataProtectionScope.CurrentUser);
            Record("build="+Build);
            string idFile=Path.Combine(dir,"device.id"),settings=Path.Combine(dir,"ports.txt");
            if(!File.Exists(idFile))File.WriteAllText(idFile,RandomHex());
            Identity=File.ReadAllText(idFile);
            if(File.Exists(settings)){
                var ports=File.ReadAllLines(settings);
                HostPort=Int32.Parse(ports[0]);SharePort=Int32.Parse(ports[1]);
            }
            var listener=new TcpListener(IPAddress.Parse(Bind),Port);
            RecordStartup("待ち受けを準備中");
            for(int attempt=0;;attempt++){
                try{listener.Start();break;}
                catch(SocketException ex){
                    if(!fromStartup||attempt>=4||
                       (ex.SocketErrorCode!=SocketError.NetworkDown&&
                        ex.SocketErrorCode!=SocketError.AddressNotAvailable&&
                        ex.SocketErrorCode!=SocketError.AddressAlreadyInUse))throw;
                    System.Threading.Thread.Sleep(1500);
                }
            }
            Record("待ち受け開始");
            new System.Threading.Thread(()=>Listen(listener)){IsBackground=true}.Start();
            new System.Threading.Thread(Discover){IsBackground=true}.Start();
            var form=new Form{Text="Strata Model Switch  •  R5",ClientSize=new Size(570,592),StartPosition=FormStartPosition.CenterScreen,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog,Font=new Font("Yu Gothic UI",10)};
            var address=new Label{Left=18,Top=14,Width=534,Text="LAN を確認中…",AutoEllipsis=true};
            var state=new Label{Left=18,Top=46,Width=535,Height=26};
            var code=new TextBox{Left=18,Top=163,Width=241,ReadOnly=true,Font=new Font("Consolas",14)};
            var renew=new Button{Text="登録コードを発行（24時間）",Left=288,Top=161,Width=218,Height=34};
            var allow=new Button{Text="LAN通信を許可（管理者）",Left=316,Top=292,Width=233,Height=34};
            var guide=new Label{Left=18,Top=76,Width=534,Height=83,Text="常用版　接続先 → Strata のリモート操作 → 番号を表示\r\nStandard　接続設定 → リモート → Strata → 一覧を更新\r\n「番号を表示」を押し、両方の番号を確認します。\r\n番号の入力は不要です。別PCからの初回登録だけ確認してください。"};
            string registrationGuide=guide.Text;
            var remaining=new Label{Left=18,Top=204,Width=535,Height=25};
            form.Controls.AddRange(new Control[]{guide,remaining,
                new Label{Left=18,Top=231,Width=535,Height=53,Text="番号は24時間・1回限り。終了や再発行で無効になります。保存済みの登録は継続します。\r\nモデルを切り替えるときはこのアプリを起動しておいてください。"},
                new Label{Left=18,Top=288,Width=296,Height=58,Text="別のPCから接続できない場合のみ →\r\n許可済みなら毎回押す必要はありません。"},
                new Label{Left=18,Top=338,Width=535,Text="Strata の配信ポート（通常は変更不要）"}});
            allow.Click+=(s,e)=>Firewall();
            renew.Click+=(s,e)=>{

                try{code.Text=Issue();}catch(Exception error){MessageBox.Show(error.Message);}};
            var local=new NumericUpDown{Left=125,Top=363,Width=92,Maximum=65535,Minimum=1,Value=HostPort};
            var lan=new NumericUpDown{Left=330,Top=363,Width=92,Maximum=65535,Minimum=1,Value=SharePort};
            EventHandler save=(s,e)=>{HostPort=(int)local.Value;SharePort=(int)lan.Value;File.WriteAllLines(settings,new[]{HostPort.ToString(),SharePort.ToString()});};
            local.ValueChanged+=save;lan.ValueChanged+=save;
            var native=new Label{Left=18,Top=399,Width=460,Text="Strata を確認中…"};
            Action layout=null;
            bool expanded=false,showSetup=false;
            var timer=new Timer{Interval=1000};
            int tick=0;bool checking=false;
            timer.Tick+=(s,e)=>{
                int seconds=(int)Math.Ceiling((expires-DateTime.UtcNow).TotalSeconds);
                if(cert==null||seconds<=0){
                    code.Clear();
                    remaining.Text=cert!=null?"期限切れです。登録が必要なら再発行してください。":"";
                }else remaining.Text=String.Format("残り {0:00}:{1:00}:{2:00}　　番号は他人に伝えないでください",seconds/3600,seconds/60%60,seconds%60);
                bool registered=Key!=null;
                bool issued=cert!=null&&seconds>0;
                if(showSetup!=(!registered||issued)){showSetup=!registered||issued;if(layout!=null)layout();}
                renew.Text=issued?"番号を再発行（24時間）":registered?"再登録用の番号を発行":"登録コードを発行（24時間）";
                if(registered&&!issued){
                    guide.Text="このPCは登録済みです。番号の入力や再発行は不要です。\r\n常用版　接続先 → セカンドPCの Strata → モデル\r\nStandard　接続設定 → リモート → Strata → 一覧を更新\r\nモデルを選び「読み込んで使う」を押してください。";
                }else guide.Text=registrationGuide;
                state.Text=Key==null?"未登録　｜　Strata のモデル切り替え専用です。LM Studio には不要です。":"登録ID "+RegistrationId()+"  "+pairedAddress+(File.Exists(Store)?"　保存済み・再登録は不要です。":"　今回のみ・終了後は再登録してください。")+"";
                if(tick++%10==0&&!checking){
                    checking=true;
                    System.Threading.Tasks.Task.Run(()=>{
                        string result,addresses=Addresses();
                        try{var info=Map(Local(null));string mode=AccessMode();result=info.ContainsKey("installed")?(mode=="own-window"?(ControlDir()!=null?"R5 · 専用画面 · Strata Control":"R5 · Strata Controlが見つかりません"):mode=="unknown"?"Strata 接続済み · 操作権限は未確認":"Strata 接続済み · 端末 "+Identity.Substring(0,8)):"モデル管理APIの形式が異なります";}
                        catch{result="Strata の起動とローカルポートを確認してください";}
                        try{form.BeginInvoke(new Action(()=>{address.Text=addresses;native.Text=result;checking=false;}));}
                        catch(InvalidOperationException){} // Closed while checking Strata.
                    });
                }
            };
            timer.Start();
            form.Controls.AddRange(new Control[]{address,state,code,renew,allow,local,lan,native,new Label{Left=18,Top=364,Width=100,Text="ローカルポート"},new Label{Left=241,Top=364,Width=84,Text="共有ポート"}});
            var auto=new CheckBox{Left=18,Top=432,Width=302,Text="サインイン時の自動起動を登録",AutoCheck=false};
            var windows=new Button{Left=395,Top=496,Width=155,Height=30,Text="Windows 設定"};
            var repair=new Button{Left=322,Top=428,Width=111,Height=32,Text="登録し直す"};
            var folder=new Button{Left=438,Top=428,Width=112,Height=32,Text="登録先を開く"};
            var delay=new Button{Left=395,Top=461,Width=155,Height=32,Text="30秒後に起動"};
            var startupState=new Label{Left=18,Top=466,Width=374,Height=25,AutoEllipsis=true};
            var last=new Label{Left=18,Top=500,Width=375,Height=28,AutoEllipsis=true,
                Text=fromStartup?(delayedRun?"今回は30秒後の自動起動です。":"今回は通知領域に自動起動しました。"):LastStartup(dir)};
            DelayState taskState=DelayState.Unknown;
            Action refresh=()=>{
                try{
                    string value=ReadRun(),target=LinkTarget();
                    bool linkHere=SamePath(target),runHere=SameCommand(value);
                    try{taskState=ReadDelay();}catch{taskState=DelayState.Unknown;}
                    bool scheduled=taskState==DelayState.Enabled||taskState==DelayState.Disabled;
                    bool? approval=linkHere?StartupApproval("StartupFolder",Path.GetFileName(StartupLink)):
                        runHere?StartupApproval("Run",RunName):null;
                    auto.Checked=linkHere||runHere||scheduled;
                    auto.Enabled=true;
                    repair.Enabled=auto.Checked||value!=null||target!=null||taskState==DelayState.Moved;
                    delay.Enabled=true;
                    delay.Text=scheduled?"通常起動に戻す":"30秒後に起動";
                    windows.Text=scheduled?"タスクを確認":"Windows 設定";
                    bool warn=taskState==DelayState.Unknown||taskState==DelayState.Disabled||(!scheduled&&approval==false);
                    startupState.ForeColor=warn?Color.Firebrick:SystemColors.ControlText;
                    startupState.Text=taskState==DelayState.Unknown?"タスクを確認できません。Windows 設定を確認。":
                        taskState==DelayState.Disabled?"遅延起動が無効です。「登録し直す」で修復。":
                        scheduled?(linkHere||runHere?"重複登録あり。「登録し直す」で一本化。":"登録済み　サインインの30秒後に通知領域で起動"):
                        approval==false?"Windows 側で無効の可能性。設定でオンに。":
                        linkHere?(value!=null?"旧登録あり。「登録し直す」で一本化できます。":
                            approval==true?"通常起動を登録済み。Windows 側も有効です。":"通常起動を登録済み。Windows 設定も確認。"):
                        runHere?"旧方式です。「登録し直す」で切り替えます。":
                        value!=null||target!=null||taskState==DelayState.Moved?"別の場所の登録です。「登録し直す」で変更。":"自動起動はオフです。";
                }catch(Exception ex){
                    auto.Enabled=repair.Enabled=delay.Enabled=false;startupState.Text=ex.Message;
                }
            };
            Action<bool,bool> change=(enable,delayed)=>{
                try{ChangeStartup(enable,delayed);}
                catch(Exception ex){
                    Record("自動起動の設定失敗 0x"+ex.HResult.ToString("X8"));
                    MessageBox.Show("登録を変更できませんでした。\r\n"+ex.Message,"自動起動の設定");
                }
                refresh();
            };
            auto.Click+=(s,e)=>change(!auto.Checked,false);
            repair.Click+=(s,e)=>change(true,taskState==DelayState.Enabled||taskState==DelayState.Disabled||taskState==DelayState.Moved);
            delay.Click+=(s,e)=>change(true,taskState!=DelayState.Enabled&&taskState!=DelayState.Disabled);
            windows.Click+=(s,e)=>{
                if(taskState==DelayState.Enabled||taskState==DelayState.Disabled){
                    try{System.Diagnostics.Process.Start(Path.Combine(Environment.SystemDirectory,"taskschd.msc"));}
                    catch{MessageBox.Show("タスク スケジューラを開き、"+TaskName+" を確認してください。");}
                }else OpenStartupSettings();
            };
            folder.Click+=(s,e)=>{
                try{System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(StartupFolder){UseShellExecute=true});}
                catch{MessageBox.Show("Windows キーと R を押し、shell:startup と入力してください。");}
            };
            form.Activated+=(s,e)=>refresh();
            refresh();
            form.Controls.AddRange(new Control[]{repair,folder,startupState,last,windows,delay});
            bool quitting=false;
            var hide=new Button{Left=18,Top=534,Width=210,Height=32,Text="通知領域に格納（×）"};
            hide.Click+=(s,e)=>form.Hide();
            var exit=new Button{Left=439,Top=534,Width=109,Height=32,Text="終了",
                BackColor=Color.FromArgb(178,46,64),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
            var log=new Button{Left=240,Top=534,Width=181,Height=32,Text="起動・終了記録"};
            log.Click+=(s,e)=>{
                try{System.Diagnostics.Process.Start("notepad.exe","\""+runtimeLog+"\"");}
                catch{MessageBox.Show("記録を開けません。"+runtimeLog);}
            };
            exit.Click+=(s,e)=>{quitting=true;form.Close();};
            form.FormClosing+=(s,e)=>{
                if(!quitting&&e.CloseReason==CloseReason.UserClosing){
                    e.Cancel=true;form.Hide();Record("×で通知領域に格納");return;
                }
                Record(quitting?"終了ボタンで終了":"終了 "+e.CloseReason);
                timer.Stop();
            };
            form.Controls.AddRange(new Control[]{auto,hide,exit,log});
            var details=new Button{Left=238,Width=186,Height=32,Text="詳細設定"};
            var advanced=new List<Control>();
            foreach(Control item in form.Controls){
                if(item.Top>=230&&item!=native&&item!=hide&&item!=exit)advanced.Add(item);
            }
            form.Controls.Add(details);
            layout=()=>{
                form.SuspendLayout();
                bool setup=expanded||showSetup;
                foreach(Control item in advanced)item.Visible=expanded;
                code.Visible=renew.Visible=remaining.Visible=setup;
                guide.Visible=setup;
                native.Top=expanded?399:setup?233:79;
                native.Width=535;
                int bottom=expanded?580:setup?270:120;
                hide.Top=exit.Top=details.Top=bottom;
                details.Text=expanded?"詳細を閉じる":"詳細設定";
                form.ClientSize=new Size(570,bottom+50);
                form.ResumeLayout();
            };
            details.Click+=(s,e)=>{expanded=!expanded;layout();};
            showSetup=Key==null;
            state.Text=showSetup?"未登録":"登録済み・再登録は不要です。";
            if(!showSetup)renew.Text="再登録用の番号を発行";
            layout();
            using(var tray=new NotifyIcon{Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath),Text=form.Text,Visible=true}){
                tray.Click+=(s,e)=>{form.Show();form.WindowState=FormWindowState.Normal;form.Activate();};
                if(fromStartup)form.Shown+=(s,e)=>{
                    RecordStartup("通知領域で待ち受け開始");
                    form.Hide();
                };
                Application.Run(form);
            }
        }catch(SocketException e){
            Record("待ち受け失敗 "+e.ErrorCode);
            RecordStartup("待ち受け失敗 ("+e.ErrorCode+")");
            MessageBox.Show(e.SocketErrorCode==SocketError.AddressAlreadyInUse?
                "ポート "+Port+" はすでに使用中です。更新版を起動済みの場合は、この画面を閉じてください。Strata Chat のモデル画面で接続状態を確認できます。":
                "補助アプリの待ち受けを開始できません。\\n"+e.Message,"Strata モデル切り替え");
        }catch(Exception e){Record("失敗 "+e.GetType().Name);RecordStartup("失敗 ("+e.GetType().Name+")");MessageBox.Show(e.Message,"Strata モデル切り替え");}
        }
    }
#endif
#endif
}
