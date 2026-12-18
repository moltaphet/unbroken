# Zero-skill attacker: every bet is fair. Units: % of funded capital.
import random
random.seed(7)
T,D,S,V,L,FEE=8.,10.,.70,.25,10.,1.   # target, max DD, trader share, vault share, funded loss limit, entry fee
def walk(up,down,step=.25):
    x=0
    while -down<x<up: x+=step if random.random()<.5 else -step
    return x>=up
N=20000
p=sum(walk(T,D) for _ in range(N))/N
print(f"pass rate with no skill: sim {p:.3f}, exact D/(D+T) = {D/(D+T):.3f}")
def daily(days=30,vol=1.5):
    e=0.;traded=0
    for _ in range(days):
        d=0.
        for _ in range(96):
            d+=random.gauss(0,vol/96**.5)
            if d<=-5 or e+d<=-D: return False
        e+=d;traded+=1
        if e>=T and traded>=5: return True
    return False
for v in (1.5,2.5,3.5): print(f"  with 5% daily limit, 5-day min, 30 days, daily vol {v}%: pass {sum(daily(30,v) for _ in range(4000))/4000:.3f}")
cost=FEE/(D/(D+T))
print(f"cost per funded account: {cost:.2f}%")
print("bond  target_win  attacker_EV  vault_EV(before fees)")
for b in (0,3,5.2,7.5,10):
    for W in (10,40,200):
        pw=L/(L+W)
        a=pw*S*W-(1-pw)*b-cost
        vlt=pw*V*W-(1-pw)*(L-b)
        print(f"{b:4} {W:8} {a:12.2f} {vlt:12.2f}")
b,W=7.5,10; n=200000; a=v=0
for _ in range(n):
    if random.random()<L/(L+W): a+=S*W; v+=V*W
    else: a-=b; v-=L-b
print(f"MC check bond 7.5 W10: attacker {a/n-cost:.2f}, vault {v/n:.2f}")
print("bond 7.5 with gap past the limit (loss = L+g):")
for g in (0,1,3): 
    pw=(L+g)/(L+g+W); print(f"  g={g}: vault EV {pw*V*W-(1-pw)*(L+g-b):.2f}")
print("bond needed so a no-skill trader cannot cost the vault, (1-V)(L+gap):")
for g in (0,1,3): print(f"  gap {g}: {(1-V)*(L+g):.2f}")
print("bond 10, gap 0-3, W=10, trading costs c (% of capital) paid by the vault:")
for c in (0,1,2):
    print("  c",c,[round(((L+g)/(L+g+10))*V*10-(10/(L+g+10))*(L+g-10)-c,2) for g in (0,1,3)])
