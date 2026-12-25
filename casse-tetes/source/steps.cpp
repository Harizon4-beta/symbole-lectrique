#include "disasm.hpp"
int main(){int n;cin>>n;vector<Piece>P(n);for(auto&p:P){int m;cin>>m;p.resize(m);for(auto&v:p)cin>>v.x>>v.y>>v.z;}Pairs q(P);Full f=disassemble(q);
 printf("{\"ok\":%s,\"levels\":[",f.ok?"true":"false");for(size_t i=0;i<f.levels.size();i++)printf("%s%d",i?",":"",f.levels[i]);printf("],\"seq\":[");
 for(size_t i=0;i<f.seq.size();i++){printf("%s{\"act\":%d,\"steps\":[",i?",":"",f.seq[i].first);auto&w=f.seq[i].second;for(size_t j=0;j<w.size();j++)printf("%s[%d,%d,%d]",j?",":"",w[j].mask,w[j].dir,w[j].k);printf("]}");}puts("]}");}
