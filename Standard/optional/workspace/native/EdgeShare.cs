using System;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Threading;
using System.Text;
using System.Threading.Tasks;

class EdgeShare {
 const int Size=262144;
 // A single bounded exchange, scoped to this Windows session. No network or disk.
 static int Main(string[] args){
  if(args.Length==0||args[0]!="chrome-extension://bfpohdfelipmedpdjplhlchagdappman/")return 2;
  try {
   using(var map=MemoryMappedFile.CreateNew(@"Local\StrataStandard.Edge.v1",Size))
   using(var view=map.CreateViewAccessor())
   using(var input=new BinaryReader(Console.OpenStandardInput()))
   using(var output=new BinaryWriter(Console.OpenStandardOutput())){
    var id=Guid.NewGuid().ToByteArray();view.WriteArray(4,id,0,16);
    var lifetime=System.Diagnostics.Stopwatch.StartNew();
    Func<byte[]> next=()=>{int n=input.ReadInt32();if(n<=0||n>Size-20)throw new InvalidDataException();
     var bytes=input.ReadBytes(n);if(bytes.Length!=n)throw new EndOfStreamException();return bytes;};
    // A clean end must reach the extension before the native port is closed.
    Action<string> send=json=>{
     var message=Encoding.UTF8.GetBytes(json);
     output.Write(message.Length);output.Write(message);output.Flush();
    };
    var receive=Task.Run(next);
    for(bool first=true;lifetime.Elapsed.TotalMinutes<15;first=false){
     if(!receive.Wait(8000))return 3;
     var data=receive.Result;
     view.WriteArray(20,data,0,data.Length);Thread.MemoryBarrier();view.Write(0,data.Length);
     receive=Task.Run(next);
     var started=lifetime.Elapsed.TotalSeconds;
     while(true){
      if(receive.IsCompleted)return 0;
      int state=view.ReadInt32(0);
      if(state==-2){send("{\"closed\":true}");return 0;}
      if(state==-1){
       send("{\"read\":true}");break;
      }
      if((state>0&&lifetime.Elapsed.TotalSeconds-started>(first?60:10))||lifetime.Elapsed.TotalMinutes>=15){
       send("{\"closed\":true}");return 0;
      }
      Thread.Sleep(120);
     }
    }
   }
  }catch(Exception){return 1;}
  return 0;
 }
}
