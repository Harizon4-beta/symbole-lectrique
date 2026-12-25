// Analyse de démontage par translations (façon BurrTools) sur pièces en voxels
#pragma once
#include <bits/stdc++.h>
using namespace std;
struct V{int x,y,z;};
typedef vector<V> Piece;
static const int D=9; // offsets relatifs -D..D
struct Pairs{ // table paresseuse des collisions
  int n; const vector<Piece>&p; vector<vector<signed char>> t; vector<set<array<int,3>>> s;
  Pairs(const vector<Piece>&p):n(p.size()),p(p),t(n*n),s(n){for(int i=0;i<n;i++)for(auto&v:p[i])s[i].insert({v.x,v.y,v.z});}
  // p[i]+d chevauche p[j] ?
  bool hit(int i,int j,int dx,int dy,int dz){
    if(abs(dx)>D||abs(dy)>D||abs(dz)>D)return false;
    auto&T=t[i*n+j]; const int N=2*D+1; if(T.empty())T.assign(N*N*N,-1);
    signed char&c=T[((dx+D)*N+dy+D)*N+dz+D]; if(c<0){c=0;for(auto&v:p[i])if(s[j].count({v.x+dx,v.y+dy,v.z+dz})){c=1;break;}}
    return c;}
};
static const int DX[6][3]={{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
struct Step{int mask,dir,k;};
typedef vector<array<signed char,3>> St;
struct Res{bool ok;int level;vector<Step> steps;int maskOut;size_t states;};
// premier détachement d'un groupe `act` depuis la position st
inline Res firstSep(Pairs&P,int act,const St&st0,size_t cap=20000){
  int n=P.n; map<St,pair<St,Step>> prev; vector<St> q{st0}; map<St,int> dep; dep[st0]=0; size_t h=0;
  auto norm=[&](St s){int r=__builtin_ctz(act);auto o=s[r];for(int i=0;i<n;i++)if(act>>i&1){for(int k=0;k<3;k++)s[i][k]-=o[k];}else s[i]={0,0,0};return s;};
  while(h<q.size()){ if(q.size()>cap)return{false,-1,{},0,q.size()};
    St s=q[h++]; int d=dep[s];
    for(int dir=0;dir<6;dir++){ const int*v=DX[dir]; int block[8]={0};
      for(int i=0;i<n;i++)if(act>>i&1){block[i]=1<<i;for(int j=0;j<n;j++)if(j!=i&&(act>>j&1))
        if(P.hit(i,j,s[i][0]+v[0]-s[j][0],s[i][1]+v[1]-s[j][1],s[i][2]+v[2]-s[j][2]))block[i]|=1<<j;}
      for(bool ch=true;ch;){ch=false;for(int i=0;i<n;i++)if(act>>i&1){int m=block[i];for(int j=0;j<n;j++)if(m>>j&1)m|=block[j];if(m!=block[i]){block[i]=m;ch=true;}}}
      set<int> C;for(int i=0;i<n;i++)if((act>>i&1)&&block[i]!=act){vector<int> a(C.begin(),C.end());C.insert(block[i]);for(int c:a)if((c|block[i])!=act)C.insert(c|block[i]);}
      for(int S:C){ St t=s; for(int k=1;k<=D+2;k++){
          bool bad=false; St u=t; for(int i=0;i<n;i++)if(S>>i&1)for(int a=0;a<3;a++)u[i][a]+=v[a];
          for(int i=0;i<n&&!bad;i++)if(S>>i&1)for(int j=0;j<n;j++)if((act>>j&1)&&!(S>>j&1))if(P.hit(i,j,u[i][0]-u[j][0],u[i][1]-u[j][1],u[i][2]-u[j][2])){bad=true;break;}
          if(bad)break; t=u;
          if(k==D+2){ // sorti
            Res r{true,d+1,{},S,q.size()}; vector<Step> w{{S,dir,k}}; St c=s; while(c!=st0){auto&pr=prev[c];w.push_back(pr.second);c=pr.first;} reverse(w.begin(),w.end()); r.steps=w; return r;}
          St m=norm(t); if(!dep.count(m)){dep[m]=d+1;prev[m]={s,{S,dir,k}};q.push_back(m);} }
      } } }
  return{false,-1,{},0,q.size()};
}
inline St zero(int n){return St(n,{0,0,0});}
// positions après les pas
inline St applySteps(Pairs&P,int act,St s,const vector<Step>&w){ int n=P.n;
  for(size_t i=0;i+1<w.size();i++){for(int a=0;a<n;a++)if(w[i].mask>>a&1)for(int k=0;k<3;k++)s[a][k]+=DX[w[i].dir][k]*w[i].k;
    int r=__builtin_ctz(act);auto o=s[r];for(int a=0;a<n;a++)if(act>>a&1)for(int k=0;k<3;k++)s[a][k]-=o[k];else s[a]={0,0,0};}
  return s;}
struct Full{bool ok;vector<int> levels;vector<pair<int,vector<Step>>> seq;};
inline Full disassemble(Pairs&P){ Full f{true,{},{}}; deque<pair<int,St>> todo; todo.push_back({(1<<P.n)-1,zero(P.n)});
  while(!todo.empty()){auto [act,s]=todo.front();todo.pop_front(); if(__builtin_popcount(act)<2)continue;
    auto t=s;int r=__builtin_ctz(act);auto o=t[r];for(int a=0;a<P.n;a++)if(act>>a&1)for(int k=0;k<3;k++)t[a][k]-=o[k];else t[a]={0,0,0};
    Res R=firstSep(P,act,t); if(!R.ok){f.ok=false;return f;} f.levels.push_back(R.level);f.seq.push_back({act,R.steps});
    St e=applySteps(P,act,t,R.steps); todo.push_back({act&~R.maskOut,e});todo.push_back({R.maskOut,e});}
  return f;}
