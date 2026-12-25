#include <bits/stdc++.h>
using namespace std;
// Pavages d'un rectangle WxH par des rectangles, solution unique (aux symétries près)
int W,H,N; int grid_[64]; // hauteur de profil
struct R{int w,h;}; 
struct Solver{int W,H;vector<R> p;long sols=0,nodes=0;long cap,ncap;vector<int> h;vector<array<int,4>> cur,first;
  bool over=false;
  void rec(int us){ if(over)return; if(++nodes>ncap){over=true;return;} int n=p.size(); if(us==(1<<n)-1){sols++;if(first.empty())first=cur;if(sols>cap)over=true;return;}
    int x=min_element(h.begin(),h.end())-h.begin(),y=h[x];int e=x;while(e<W&&h[e]==y)e++;int gap=e-x;
    // élagage : la plus petite dimension restante doit tenir
    int mn=99;for(int i=0;i<n;i++)if(!(us>>i&1))mn=min(mn,min(p[i].w,p[i].h)); if(gap<mn)return;
    for(int i=0;i<n;i++)if(!(us>>i&1))for(int o=0;o<2;o++){int w=o?p[i].h:p[i].w,q=o?p[i].w:p[i].h;if(o&&w==q)break;if(w>gap||y+q>H)continue; if(gap-w>0&&gap-w<mn)continue;
      for(int k=0;k<w;k++)h[x+k]=y+q;cur.push_back({x,y,w,q});rec(us|1<<i);cur.pop_back();for(int k=0;k<w;k++)h[x+k]=y;}}
  void run(){h.assign(W,0);rec(0);}
};
int main(int c,char**v){mt19937_64 g(atoll(v[1]));double T=atof(v[2]);W=atoi(v[3]);H=atoi(v[4]);N=atoi(v[5]);int sym=W==H?8:4;
  auto t0=chrono::steady_clock::now();auto el=[&]{return chrono::duration<double>(chrono::steady_clock::now()-t0).count();};long gen=0,uni=0;
  while(el()<T){ int A=4+g()%4,B=4+g()%4; vector<int> occ(A*B,0);vector<array<int,4>> r;bool ok=true;
    for(int y=0;y<B&&ok;y++)for(int x=0;x<A&&ok;x++)if(!occ[y*A+x]){int mw=0;while(x+mw<A&&!occ[y*A+x+mw])mw++;int w=1+g()%min(mw,3),q=1+g()%min(B-y,3);for(int j=0;j<q;j++)for(int i=0;i<w;i++)occ[(y+j)*A+x+i]=1;r.push_back({x,y,w,q});if((int)r.size()>N)ok=false;}
    if(!ok||(int)r.size()!=N)continue;
    for(int i=0;i<N&&ok;i++)for(int j=0;j<N&&ok;j++){int x0=min(r[i][0],r[j][0]),y0=min(r[i][1],r[j][1]),x1=max(r[i][0]+r[i][2],r[j][0]+r[j][2]),y1=max(r[i][1]+r[i][3],r[j][1]+r[j][3]);if((x1-x0==A&&y1-y0==B)||i==j)continue;int ar=0;for(auto&a:r)if(a[0]>=x0&&a[1]>=y0&&a[0]+a[2]<=x1&&a[1]+a[3]<=y1)ar+=a[2]*a[3];if(ar==(x1-x0)*(y1-y0))ok=false;}
    if(!ok)continue; gen++; auto r0=r;
    auto cuts=[&](int n,int L){vector<int> c(n+1);int free=L-2*n;vector<int> z(n-1);for(auto&q:z)q=g()%(free+1);sort(z.begin(),z.end());c[0]=0;for(int i=1;i<n;i++)c[i]=2*i+z[i-1];c[n]=L;return c;};
    for(int rep=0;rep<400&&el()<T;rep++){ r=r0; ok=true; auto cx=cuts(A,W),cy=cuts(B,H); for(auto&a:r){int X=cx[a[0]],Y=cy[a[1]],X2=cx[a[0]+a[2]],Y2=cy[a[1]+a[3]];a={X,Y,X2-X,Y2-Y};int mn=min(a[2],a[3]),mx=max(a[2],a[3]);if(mn<4||mx>4*mn||a[2]*a[3]>W*H/5)ok=false;}
    if(!ok)continue; 
    set<pair<int,int>> d;for(auto&a:r)d.insert({min(a[2],a[3]),max(a[2],a[3])}); if((int)d.size()<N)continue;
    Solver s;s.W=W;s.H=H;for(auto&a:r)s.p.push_back({a[2],a[3]});s.cap=sym;s.ncap=8000000;s.run(); if(s.over||s.sols!=sym)continue; uni++;
    printf("%ld",s.nodes);for(auto&a:r)printf(" %d,%d,%d,%d",a[0],a[1],a[2],a[3]);puts("");fflush(stdout);}}
  fprintf(stderr,"gen %ld uni %ld\n",gen,uni);}
