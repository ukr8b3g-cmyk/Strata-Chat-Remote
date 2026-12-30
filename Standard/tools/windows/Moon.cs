using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

class Moon {
    static byte[] Render(int n) {
        using(var img=new Bitmap(n,n,PixelFormat.Format32bppArgb))
        using(var g=Graphics.FromImage(img))
        using(var outline=new GraphicsPath())
        using(var sky=new LinearGradientBrush(new Point(30,0),new Point(190,250),Color.FromArgb(30,100,101),Color.FromArgb(5,36,50))) {
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.ScaleTransform(n/256f,n/256f);
            outline.AddArc(5,5,120,120,180,90);
            outline.AddArc(131,5,120,120,270,90);
            outline.AddArc(131,131,120,120,0,90);
            outline.AddArc(5,131,120,120,90,90);
            outline.CloseFigure();
            g.FillPath(sky,outline);
            using(var moon=new GraphicsPath())
            using(var cream=new LinearGradientBrush(new Point(70,52),new Point(159,204),Color.FromArgb(255,252,220),Color.FromArgb(230,236,186))) {
                moon.AddBezier(146,46,89,38,39,84,48,144);
                moon.AddBezier(48,144,56,204,119,230,169,203);
                moon.AddBezier(169,203,191,191,206,171,211,149);
                moon.AddBezier(211,149,168,183,108,151,111,99);
                moon.AddBezier(111,99,112,77,124,57,146,46);
                g.FillPath(cream,moon);
                using(var star=new GraphicsPath()) {
                    star.AddBezier(181,49,184,77,190,84,214,89);
                    star.AddBezier(214,89,190,94,184,101,181,128);
                    star.AddBezier(181,128,177,101,171,94,147,89);
                    star.AddBezier(147,89,171,84,177,77,181,49);
                    g.FillPath(cream,star);
                }
            }
            using(var ms=new MemoryStream()){img.Save(ms,ImageFormat.Png);return ms.ToArray();}
        }
    }
    static void Main(string[] args){
        int[] sizes={16,20,24,32,40,48,64,96,128,256};
        using(var file=new BinaryWriter(File.Create(args[0]))){
            file.Write((short)0);file.Write((short)1);file.Write((short)sizes.Length);
            int offset=6+16*sizes.Length;
            foreach(int n in sizes){
                byte[] png=Render(n);
                file.Write((byte)n);file.Write((byte)n);file.Write((short)0);
                file.Write((short)1);file.Write((short)32);file.Write(png.Length);file.Write(offset);
                long pos=file.BaseStream.Position;file.BaseStream.Position=offset;file.Write(png);offset+=png.Length;file.BaseStream.Position=pos;
                if(n==256)File.WriteAllBytes(args[1],png);
            }
        }
    }
}
