#include "disasm.hpp"
// 6 barres 2x2x6, 32 cellules ambiguës
struct Slot{int ax;int lo[3],hi[3];};
Slot S[6]; map<array<int,3>,int> amb; vector<array<int,3>> cells; vector<int> own;
int bitOf(int x,int y,int z){auto it=amb.find({x,y,z});return it==amb.end()?-1:it->second;}
struct Cand{uint32_t m;};
int main(int c,char**v){ uint64_t seed=c>1?atoll(v[1]):1; double T=c>2?atof(v[2]):50; int minLevel=c>3?atoi(v[3]):4; mt19937_64 g(seed);
  int k=0; for(int a=0;a<3;a++)for(int s=0;s<2;s++){Slot&q=S[k++];q.ax=a;int b=(a+1)%3,cc=(a+2)%3;q.lo[a]=0;q.hi[a]=5;q.lo[b]=2;q.hi[b]=3;q.lo[cc]=s?3:1;q.hi[cc]=s?4:2;}
  map<array<int,3>,int> cnt; for(int i=0;i<6;i++)for(int x=S[i].lo[0];x<=S[i].hi[0];x++)for(int y=S[i].lo[1];y<=S[i].hi[1];y++)for(int z=S[i].lo[2];z<=S[i].hi[2];z++)cnt[{x,y,z}]|=1<<i;
  for(auto&e:cnt)if(__builtin_popcount(e.second)>1){amb[e.first]=cells.size();cells.push_back(e.first);own.push_back(e.second);}
  if(cells.size()!=32){printf("amb %zu\n",cells.size());return 1;}
  // coordonnées locales d'une barre : t (axe), a (b-lo), b (cc-lo)
  auto glob=[&](int s,int t,int a,int b){array<int,3> r;int ax=S[s].ax,B=(ax+1)%3,C=(ax+2)%3;r[ax]=t;r[B]=S[s].lo[B]+a;r[C]=S[s].lo[C]+b;return r;};
  // forme = 24 bits t*4+a*2+b, 8 orientations (rotations propres conservant l'axe)
  auto rot=[&](uint32_t sh,int o){uint32_t r=0;for(int t=0;t<6;t++)for(int a=0;a<2;a++)for(int b=0;b<2;b++)if(sh>>(t*4+a*2+b)&1){int T=t,A=a,B=b;for(int i=0;i<(o&3);i++){int n=1-B;B=A;A=n;}if(o&4){T=5-T;A=1-A;}r|=1u<<(T*4+A*2+B);}return r;};
  // attention : inversion t + inversion a = rotation propre de 180° autour de b
  uint32_t ambLoc[6]; for(int s=0;s<6;s++){ambLoc[s]=0;for(int t=0;t<6;t++)for(int a=0;a<2;a++)for(int b=0;b<2;b++){auto q=glob(s,t,a,b);if(bitOf(q[0],q[1],q[2])>=0)ambLoc[s]|=1u<<(t*4+a*2+b);}}
  auto toMask=[&](int s,uint32_t sh,uint32_t&m){m=0;for(int i=0;i<24;i++){auto q=glob(s,i>>2,i>>1&1,i&1);int b=bitOf(q[0],q[1],q[2]);if(b<0){if(!(sh>>i&1))return false;}else if(sh>>i&1)m|=1u<<b;}return true;};
  auto conn=[&](uint32_t sh){uint32_t f=sh&-sh;for(;;){uint32_t n=f;for(int i=0;i<24;i++)if(f>>i&1){int t=i>>2,a=i>>1&1,b=i&1;if(t)n|=1u<<(i-4);if(t<5)n|=1u<<(i+4);n|=1u<<(t*4+(1-a)*2+b);n|=1u<<(t*4+a*2+1-b);}n&=sh;if(n==f)break;f=n;}return f==sh;};
  auto printable=[&](uint32_t sh){for(int o=0;o<4;o++){bool ok=true;for(int t=0;t<6&&ok;t++)for(int l=0;l<2;l++){int lowi,upi;if(o==0){lowi=t*4+l*2;upi=lowi+1;}else if(o==1){upi=t*4+l*2;lowi=upi+1;}else if(o==2){lowi=t*4+l;upi=lowi+2;}else{upi=t*4+l;lowi=upi+2;}if((sh>>upi&1)&&!(sh>>lowi&1)){ok=false;break;}}if(ok)return true;}return false;};
  vector<vector<pair<uint32_t,uint32_t>>> cand(6);
  for(int s=0;s<6;s++){vector<int> bits;for(int i=0;i<24;i++)if(ambLoc[s]>>i&1)bits.push_back(i);
    for(int q=0;q<(1<<bits.size());q++){uint32_t sh=0xffffff;for(size_t i=0;i<bits.size();i++)if(q>>i&1)sh&=~(1u<<bits[i]);if(!conn(sh)||!printable(sh))continue;
      // pas de goulot : au moins 1 cellule commune entre tranches (assuré par conn)
      uint32_t m;toMask(s,sh,m);cand[s].push_back({sh,m});}}
  fprintf(stderr,"cand %zu bits %d\n",cand[0].size(),__builtin_popcount(ambLoc[0]));
  auto t0=chrono::steady_clock::now(); auto el=[&]{return chrono::duration<double>(chrono::steady_clock::now()-t0).count();};
  long tries=0,asm_=0; int best=0;
  auto toPiece=[&](int s,uint32_t sh){Piece p;for(int i=0;i<24;i++)if(sh>>i&1){auto q=glob(s,i>>2,i>>1&1,i&1);p.push_back({q[0],q[1],q[2]});}return p;};
  // recherche locale : affectation des 32 cellules
  map<uint32_t,char> okc; auto good=[&](uint32_t sh){auto it=okc.find(sh);if(it!=okc.end())return (bool)it->second;bool r=conn(sh)&&printable(sh)&&sh!=0xffffff;okc[sh]=r;return r;};
  int inv[6][32];memset(inv,-1,sizeof inv);for(int s=0;s<6;s++)for(int i=0;i<24;i++){auto q=glob(s,i>>2,i>>1&1,i&1);int b=bitOf(q[0],q[1],q[2]);if(b>=0)inv[s][b]=i;}
  map<int,long> hist; vector<int> A(32,-1); double curS=-1e9; double tr=0; 
  auto shapes=[&](const vector<int>&A,uint32_t*sh){for(int s=0;s<6;s++)sh[s]=0xffffff&~ambLoc[s];for(int b=0;b<32;b++)if(A[b]>=0)sh[A[b]]|=1u<<inv[A[b]][b];};
  auto restart=[&]{ for(;;){ uint32_t sh[6]; 
      // chaque barre part pleine, on retire au hasard jusqu'à compatibilité
      for(int b=0;b<32;b++){vector<int> o;for(int s=0;s<6;s++)if(own[b]>>s&1)o.push_back(s);A[b]=o[g()%o.size()];}
      shapes(A,sh); 
      for(int it=0;it<3000;it++){int bad=0;for(int s=0;s<6;s++)bad+=!good(sh[s]);if(!bad){curS=-1e9;return;}
        vector<int> B=A;int b=g()%32;vector<int> o{-1};for(int s=0;s<6;s++)if(own[b]>>s&1)o.push_back(s);B[b]=o[g()%o.size()];uint32_t s2[6];shapes(B,s2);int bad2=0;for(int s=0;s<6;s++)bad2+=!good(s2[s]);if(bad2<=bad||g()%50==0){A=B;memcpy(sh,s2,sizeof sh);}}}};
  restart(); int stall=0; set<vector<uint32_t>> done;
  while(el()<T){ tries++; vector<int> B=A; int nf=1+g()%3; for(int q=0;q<nf;q++){int b=g()%32;vector<int> o{-1};for(int s=0;s<6;s++)if(own[b]>>s&1)o.push_back(s);B[b]=o[g()%o.size()];}
    uint32_t sh[6]; shapes(B,sh); bool ok=true;for(int s=0;s<6;s++)ok&=good(sh[s]); if(!ok)continue; asm_++;
    int holes=0;for(int b=0;b<32;b++)holes+=B[b]<0; if(holes>10)continue;
    vector<Piece> P;for(int s=0;s<6;s++)P.push_back(toPiece(s,sh[s])); Pairs pr(P); Res r=firstSep(pr,63,zero(6),4000); hist[r.ok?r.level:-1]++;
    double sc=r.ok?r.level*10-holes*0.7:(r.states>1?-3+min(6.0,(double)r.states*0.3):-8)-holes*0.7;
    if(sc>curS||exp((sc-curS)/2.0)*1e6>g()%1000000){ if(sc>curS)stall=0; A=B;curS=sc;} if(++stall>4000){restart();stall=0;continue;}
    if(!r.ok||r.level<minLevel)continue; vector<uint32_t> key(sh,sh+6); if(!done.insert(key).second)continue;
    Full f=disassemble(pr); if(!f.ok)continue;
    // unicité
    vector<pair<uint32_t,uint32_t>> plc[6][6]; for(int p=0;p<6;p++)for(int s=0;s<6;s++){set<uint32_t> seen;for(int o=0;o<8;o++){uint32_t q=rot(sh[p],o),m;if(seen.count(q))continue;if(toMask(s,q,m)){seen.insert(q);plc[p][s].push_back({m,q});}}}
    long nasm=0; int nsol=0; bool over=false; array<uint32_t,6> cur; int slotOf[6]; set<vector<pair<int,uint32_t>>> sols;
    function<void(int,uint32_t,int)> rec=[&](int p,uint32_t u,int us){ if(over)return; if(p==6){nasm++; vector<Piece> Q(6);for(int i=0;i<6;i++)Q[i]=toPiece(slotOf[i],cur[i]); Pairs qq(Q); Full ff=disassemble(qq); if(ff.ok)nsol++; if(nsol>2||nasm>400)over=true; return;}
      for(int s=0;s<6;s++){if(us>>s&1)continue; if(p==0&&s)break; for(auto&e:plc[p][s])if(!(e.first&u)){cur[p]=e.second;slotOf[p]=s;rec(p+1,u|e.first,us|1<<s);}}};
    rec(0,0,0); // pièce 0 fixée dans l'emplacement 0, stabilisateur d'ordre 2 => solution unique = 2 comptages
    hist[100+min(9,nsol)]++; if(over||nsol!=2)continue; 
    set<uint32_t> dist;for(int p=0;p<6;p++){uint32_t mn=~0u;for(int o=0;o<8;o++)mn=min(mn,rot(sh[p],o));dist.insert(mn);}
    printf("LEVEL");for(int l:f.levels)printf(" %d",l);printf(" | trous %d asm %ld distinctes %zu | ",holes,nasm/2,dist.size());for(int s=0;s<6;s++)printf("%06x ",sh[s]);puts("");fflush(stdout); 
  }
  fprintf(stderr,"tries %ld asm %ld |",tries,asm_);for(auto&h:hist)fprintf(stderr," %d:%ld",h.first,h.second);fprintf(stderr,"\n");
}
