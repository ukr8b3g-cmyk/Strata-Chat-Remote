#include "world/dio.h"
#include "world/stonemask.h"
#include "world/cheaptrick.h"
#include "world/d4c.h"
#include "world/synthesis.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
#include <chrono>
#include <fcntl.h>
#include <io.h>
using namespace std;
using V=vector<double>;
constexpr int fs=48000, hop=240, beat=20000, overlap=1440;
bool expressive=false;
struct Matrix {
 V flat; vector<double*> row;
 Matrix(int n,int w):flat(n*w),row(n){for(int j=0;j<n;j++)row[j]=flat.data()+j*w;}
};

double smooth(double v){v=clamp(v,0.,1.);return v*v*(3-2*v);}
int main(int argc,char**)try{
 _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
 for(int line=0;line<1;line++){
  int len=0;if(fread(&len,4,1,stdin)!=1||len<4800||len>480000)return 2;
  V x(len);if(fread(x.data(),8,len,stdin)!=len)return 3;
  int n=GetSamplesForDIO(fs,len,5);
  V t(n),raw(n),f(n);
  DioOption d;InitializeDioOption(&d);d.f0_floor=73;d.f0_ceil=660;
  Dio(x.data(),len,fs,&d,t.data(),raw.data());
  StoneMask(x.data(),len,fs,t.data(),raw.data(),n,f.data());
    
  for(int i=2;i<n-2;i++){
   if(!f[i]&&f[i-1]&&f[i+1])f[i]=(f[i-1]+f[i+1])*.5;
   if(f[i]&&!f[i-1]&&!f[i+1])f[i]=0;
  }
  
  // Independent time domain periodicity. Guard against DIO losing high sung vowels.
  V prob(n),alt(n),orig=f;
  for(int i=0;i<n;i++){
    int lo=max(0,i*hop-720),hi=min(len,i*hop+720);
    double mean=0;for(int k=lo;k<hi;k++)mean+=x[k];mean/=hi-lo;
    V corr(450);
    for(int lag=59;lag<=444;lag++){
      double a=0,b=0,ab=0;
      for(int k=lo;k<hi-lag;k+=3){
        double u=x[k]-mean,v=x[k+lag]-mean;
        a+=u*u;b+=v*v;ab+=u*v;
      }
      corr[lag]=ab/sqrt(a*b+1.e-14);
    }
    int best=60;
    for(int k=60;k<444;k++)if(corr[k]>corr[best])best=k;
    for(int k=60;k<best;k++)if(corr[k]>=max(.60,.92*corr[best])&&corr[k]>=corr[k+1]&&corr[k]>corr[k-1]){best=k;break;}
    prob[i]=corr[best];alt[i]=48000./best;
  }
  for(int i=0;i<n;i++){
   double e=0;for(int k=max(0,i*hop-240);k<min(len,i*hop+240);k++)e+=x[k]*x[k];e=sqrt(e/480);
   if(argc>1&&e>.004&&prob[i]>.63&&(!f[i]||(prob[i]>.85&&abs(f[i]-alt[i])>.3*alt[i])))f[i]=alt[i];
   fprintf(stderr,"%d %d %.3f %.3f %.3f %.3f %.3f\n",line,i,orig[i],alt[i],prob[i],e,f[i]);
  }
  if(argc==6) return 0;
  CheapTrickOption c;InitializeCheapTrickOption(fs,&c);
  int fft=GetFFTSizeForCheapTrick(fs,&c),bins=fft/2+1;
  Matrix spec(n,bins),noise(n,bins);
  CheapTrick(x.data(),len,fs,t.data(),f.data(),n,&c,spec.row.data());
  D4COption a;InitializeD4COption(&a);
  D4C(x.data(),len,fs,t.data(),f.data(),n,fft,&a,noise.row.data());
  for(int k=0;k<2;k++){
   if((argc==2||argc==5)&&k){V discard(751*3),zero(180000);if(fread(discard.data(),8,discard.size(),stdin)!=discard.size())return 4;fwrite(zero.data(),8,zero.size(),stdout);continue;}
   Matrix sp(751,bins),ap(751,bins);V pitch(751),out(180000),gain(751);
   for(int j=0;j<=750;j++){
    double p[3];if(fread(p,8,3,stdin)!=3)return 4;
    double pos=clamp(p[0]/5,0.,n-1.001);int h=int(pos);double w=pos-h;
    pitch[j]=f[int(pos+.5)]>0?p[1]:0;
    gain[j]=p[2];
    if(k){
     double confidence=0;
     for(int a=-8;a<=8;a++)confidence+=f[clamp(h+a,0,n-1)]>0?1.:0.;
     gain[j]*=.04+.96*smooth(confidence/17.);
    }
    for(int b=0;b<bins;b++){
     sp.row[j][b]=spec.row[h][b]*(1-w)+spec.row[h+1][b]*w;
          ap.row[j][b]=noise.row[h][b]*(1-w)+noise.row[h+1][b]*w;
     if(argc>2&&pitch[j]>0){
      double weight=smooth((prob[h]-.42)/.43);
      double cap=argc>=4 ? .035+.965*smooth((b-65.)/220.) : .055+.945*smooth(b/220.);
      ap.row[j][b]+=weight*(min(ap.row[j][b],cap)-ap.row[j][b]);
     }
     if(pitch[j]>0&&b<115)ap.row[j][b]=min(ap.row[j][b],.14+.86*smooth(b/115.));
    }
   }
   
   V g=gain;
   for(int j=4;j<747;j++){
    double sum=0;for(int d=-4;d<=4;d++)sum+=g[j+d]*(5-abs(d));
    gain[j]=sum/25.;
   }
   Synthesis(pitch.data(),751,sp.row.data(),ap.row.data(),fft,5,fs,180000,out.data());
   for(int i=0;i<180000;i++){int j=i/hop;out[i]*=gain[j]+(gain[j+1]-gain[j])*(i%hop)/hop;}
   fwrite(out.data(),8,out.size(),stdout);
  }
 }
 return 0;
}catch(...){return 5;}

