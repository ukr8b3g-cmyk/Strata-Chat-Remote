using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;
class Launch {
    [STAThread] static int Main(){
        string root=AppDomain.CurrentDomain.BaseDirectory;
        try{
            Process.Start(new ProcessStartInfo(Path.Combine(root,"runtime","pythonw.exe"),"-B -X utf8 app.py"){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true});
            return 0;
        } catch(Exception e){MessageBox.Show(e.Message,"Strata Chat Remote");return 1;}
    }
}
