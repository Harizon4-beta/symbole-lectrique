#include "disasm.hpp"
// Découpes du 3x3x3 en 6 polycubes, solution unique, imprimables sans support
typedef uint32_t M;
int id(int x,int y,int z){return x*9+y*3+z;}
int main(int c,char**v){mt19937_64 g(atoll(v[1]));double T=atof(v[2]);
  vector<vector<int>> nb(27);for(int x=0;x<3;x++)for(int y=0;y<3;y++)for(int z=0;z<3;z++)for(int d=0;d<6;d++){int X=x+DX[d][0],Y=y+DX[d][1],Z=z+DX[d][2];if(X>=0&&X<3&&Y>=0&&Y<3&&Z>=0&&Z<3)nb[id(x,y,z)].push_back(id(X,Y,Z));}
  vector<array<int,9>> R; {int p[3]={0,1,2};do for(int s=0;s<8;s++){int m[9]={0};for(int i=0;i<3;i++)m[i*3+p[i]]=(s>>i&1)?-1:1;int det=m[0]*(m[4]*m[8]-m[5]*m[7])-m[1]*(m[3]*m[8]-m[5]*m[6])+m[2]*(m[3]*m[7]-m[4]*m[6]);if(det==1){array<int,9>a;copy(m,m+9,a.begin());R.push_back(a);}}while(next_permutation(p,p+3));}
  auto placements=[&](M m){set<M> S;for(auto&r:R){vector<array<int,3>> q;int mn[3]={9,9,9},mx[3]={-9,-9,-9};for(int i=0;i<27;i++)if(m>>i&1){int a[3]={i/9,i/3%3,i%3};array<int,3>b;for(int k=0;k<3;k++){b[k]=r[k*3]*a[0]+r[k*3+1]*a[1]+r[k*3+2]*a[2];mn[k]=min(mn[k],b[k]);mx[k]=max(mx[k],b[k]);}q.push_back(b);}
      for(int x=0;x<=2-(mx[0]-mn[0]);x++)for(int y=0;y<=2-(mx[1]-mn[1]);y++)for(int z=0;z<=2-(mx[2]-mn[2]);z++){M n=0;for(auto&b:q)n|=1u<<id(b[0]-mn[0]+x,b[1]-mn[1]+y,b[2]-mn[2]+z);S.insert(n);}}return vector<M>(S.begin(),S.end());};
  auto printable=[&](M m){for(int d=0;d<6;d++){bool ok=true;for(int i=0;i<27&&ok;i++)if(m>>i&1){int a[3]={i/9,i/3%3,i%3};bool gap=false;for(int k=1;k<3;k++){int X=a[0]-DX[d][0]*k,Y=a[1]-DX[d][1]*k,Z=a[2]-DX[d][2]*k;if(X<0||X>2||Y<0||Y>2||Z<0||Z>2)break;if(!(m>>id(X,Y,Z)&1))gap=true;else if(gap)ok=false;}
      // cellule en porte-à-faux : pas au niveau le plus bas et rien dessous
      if(ok){int lvl=a[0]*DX[d][0]+a[1]*DX[d][1]+a[2]*DX[d][2];int mnl=99;for(int j=0;j<27;j++)if(m>>j&1)mnl=min(mnl,(j/9)*DX[d][0]+(j/3%3)*DX[d][1]+(j%3)*DX[d][2]);if(lvl>mnl){int X=a[0]-DX[d][0],Y=a[1]-DX[d][1],Z=a[2]-DX[d][2];if(X<0||X>2||Y<0||Y>2||Z<0||Z>2||!(m>>id(X,Y,Z)&1))ok=false;}}}
      if(ok)return true;}return false;};
  auto t0=chrono::steady_clock::now();auto el=[&]{return chrono::duration<double>(chrono::steady_clock::now()-t0).count();};
  map<int,long> H; vector<int> sizes={5,5,5,4,4,4};
  while(el()<T){ M used=0;vector<M> P;bool ok=true;shuffle(sizes.begin(),sizes.end(),g);
    for(int s:sizes){vector<int> f;for(int i=0;i<27;i++)if(!(used>>i&1))f.push_back(i);// graine la plus contrainte
      int b=-1,bd=9;shuffle(f.begin(),f.end(),g);for(int i:f){int d=0;for(int n:nb[i])d+=!(used>>n&1);if(d<bd){bd=d;b=i;}}M m=1u<<b;
      while(__builtin_popcount(m)<s){vector<int> o;for(int i=0;i<27;i++)if(m>>i&1)for(int n:nb[i])if(!((used|m)>>n&1))o.push_back(n);if(o.empty()){ok=false;break;}m|=1u<<o[g()%o.size()];}
      if(!ok)break;used|=m;P.push_back(m);}
    if(!ok)continue; int flat=0;for(M m:P){if(!printable(m)){ok=false;break;}bool fl=false;for(int k=0;k<3;k++){set<int> l;for(int i=0;i<27;i++)if(m>>i&1)l.insert(k==0?i/9:k==1?i/3%3:i%3);fl|=l.size()==1;}flat+=fl;} if(!ok||flat>2)continue;
    vector<vector<M>> pl;set<M> canon;for(M m:P){pl.push_back(placements(m));canon.insert(pl.back()[0]);} if(canon.size()<6)continue;
    // comptage exact : pièce la plus contrainte fixée modulo les 24 rotations => on compte tout / 24
    long n=0,nodes=0;vector<M> cur(6);function<void(M,int)> rec=[&](M u,int us){if(n>24)return;nodes++;if(us==63){n++;return;}int cell=__builtin_ctz(~u&0x7ffffff);for(int p=0;p<6;p++)if(!(us>>p&1))for(M m:pl[p])if((m>>cell&1)&&!(m&u))rec(u|m,us|1<<p);};
    rec(0,0);H[min(n/24,9L)]++; if(n!=24)continue;
    vector<Piece> Q;for(M m:P){Piece q;for(int i=0;i<27;i++)if(m>>i&1)q.push_back({i/9,i/3%3,i%3});Q.push_back(q);}Pairs pr(Q);Full f=disassemble(pr);if(!f.ok)continue;
    int sum=0;for(int l:f.levels)sum+=l; printf("%d plates=%d noeuds=%ld niveaux",sum,flat,nodes);for(int l:f.levels)printf(" %d",l);printf(" |");for(M m:P)printf(" %07x",m);puts("");}
  for(auto&h:H)fprintf(stderr,"%d:%ld ",h.first,h.second);fprintf(stderr,"\n");}
