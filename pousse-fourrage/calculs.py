"""Robot pousse-fourrage : note de calcul (unités SI, contraintes en MPa).

Lancer : python3 calculs.py
Chaque hypothèse est dans H ; changer une valeur recalcule tout.
Le classeur nomenclature-et-calculs.xlsx refait les mêmes calculs en formules.
"""
from math import acos, pi, sin, sqrt, tan

g = 9.81

H = dict(
    # Ration
    masse_ration=2400.0, longueur=70.0, rho=300.0, largeur_andain=0.60,
    phi=0.7243,          # frottement interne ensilage maïs 79,1 % (rad), CSBE 1977 table I
    mu_sol_ration=0.80,  # mesuré 0,66 sur béton taloché, majoré pour béton rugueux
    k_bourrage=1.5,
    # Robot
    masse=600.0, D_jupe=1.10, repousse=0.30,
    part_motrices=0.75, mu_pneu=0.40, c_roul=0.03, pente=0.02, F_bavette=42.0,
    D_roue=0.25, voie=0.70, empattement=0.50, recul_essieu=0.10, h_poussee=0.30,
    # Transmission
    C_mot_S1=0.80, C_mot_S2=1.12, n_mot=3000.0, i_red=80.0, eta_red=0.62,
    z1=15, z2=38, pas=12.7, eta_ch=0.95, v_auto=0.15,
    # Énergie
    passages=10, U=24.0, Ah=110.0, P_elec=35.0,
    eta_mot=0.70, eta_red_partiel=0.55, eta_var=0.95,
)


def calcul(h=H):
    r = {}
    H_ = type("H", (), h)
    # 1. Ration
    q = H_.masse_ration / H_.longueur
    S = q / H_.rho
    ht = 2 * S / H_.largeur_andain
    r.update(q=q, section=S, hauteur=ht)
    # 2. Poussée : butée de Rankine + frottement au sol, sur l'arc en contact
    R = H_.D_jupe / 2
    a = acos(1 - H_.repousse / R)
    Kp = tan(pi / 4 + H_.phi / 2) ** 2
    pb = 0.5 * Kp * H_.rho * g * ht**2
    pf = q * g * H_.mu_sol_ration
    p = pb + pf
    Fx = p * H_.repousse * H_.k_bourrage
    Fy = p * R * sin(a) * H_.k_bourrage
    r.update(angle=a * 180 / pi, Kp=Kp, p_butee=pb, p_frott=pf, Fx=Fx, Fy=Fy, F_jupe=sqrt(Fx**2 + Fy**2))
    # 3. Adhérence
    P = H_.masse * g
    Froul, Fpente = H_.c_roul * P, H_.pente * P
    Fl = Fx + Froul + Fpente + H_.F_bavette
    Fres = sqrt(Fl**2 + Fy**2)
    Fadh = H_.mu_pneu * H_.part_motrices * P
    r.update(poids=P, F_roul=Froul, F_pente=Fpente, F_long=Fl, F_res=Fres, F_adh=Fadh, s_adh=Fadh / Fres)
    # 4. Couple aux roues
    Mz = Fy * H_.recul_essieu
    F_max = Fl / 2 + Mz / H_.voie
    Rr = H_.D_roue / 2
    C_req = F_max * Rr
    ich = H_.z2 / H_.z1
    C1 = H_.C_mot_S1 * H_.i_red * H_.eta_red * ich * H_.eta_ch
    C2 = H_.C_mot_S2 * H_.i_red * H_.eta_red * ich * H_.eta_ch
    n_roue = H_.n_mot / H_.i_red / ich
    r.update(Mz=Mz, F_roue_max=F_max, C_requis=C_req, i_total=H_.i_red * ich, C_S1=C1, C_S2=C2,
             s_couple=C1 / C_req, n_roue=n_roue, v_max=pi * H_.D_roue * n_roue / 60)
    # 5. Stabilité au renversement (tricycle), CdG à 25 % de l'empattement devant l'essieu
    xg = (1 - H_.part_motrices) * H_.empattement
    dx, dy = H_.empattement, H_.voie / 2
    bras = (dy * (dx - xg)) / sqrt(dx**2 + dy**2)
    r.update(bras=bras, s_renv=P * bras / (Fy * H_.h_poussee))
    # 6. Arrêt
    vm = r["v_max"]
    r.update(Ec=0.5 * H_.masse * vm**2, d_arret=1000 * (vm * 0.10 + vm**2 / (2 * H_.mu_pneu * H_.part_motrices * g)))
    # 7. Énergie
    Fm = pf * H_.repousse + Froul + H_.F_bavette
    d = 2 * H_.longueur
    eta = H_.eta_mot * H_.eta_red_partiel * H_.eta_ch * H_.eta_var
    t = d / H_.v_auto
    Wt, We = Fm * d / eta / 3600, H_.P_elec * t / 3600
    Wj = (Wt + We) * H_.passages
    Wbat = H_.U * H_.Ah
    r.update(F_moy=Fm, eta=eta, t_passage=t / 60, W_passage=Wt + We, W_jour=Wj, W_bat=Wbat,
             DoD_jour=100 * Wj / Wbat, passages_50=0.5 * Wbat / (Wt + We), km_jour=d * H_.passages / 1000)
    # 8. Axe de roue fixe Ø30, inox 304, porté par 2 joues (portée 130 mm)
    Dp2 = H_.pas / sin(pi / H_.z2)
    Qr = P * H_.part_motrices / 2
    Wax = pi * 30**3 / 32
    Fch, Fch2 = 2000 * C_req / Dp2, 2000 * C2 / Dp2
    s_nom = (1.2 * Qr + Fch) * 130 / 4 / Wax
    s_max = (2.0 * Qr + Fch2) * 130 / 4 / Wax
    # endurance : Rm 520, usiné, Ø30, fiabilité 99 %, milieu corrosif 0,6
    Se = 0.5 * 520 * (4.51 * 520**-0.265) * (1.24 * 30**-0.107) * 0.814 * 0.6
    sa = sm = s_nom / 2
    r.update(Q_roue=Qr, Dp2=Dp2, F_chaine=Fch, F_chaine_max=Fch2, s_chaine=17800 / Fch2,
             axe_max=s_max, axe_s=210 / s_max, axe_Se=Se, axe_nf=1 / (sa / Se + sm / 520))
    # 9. Longerons 2 x tube 60x40x4 S235, portée = empattement, coefficient dynamique 2
    I = (40 * 60**3 - 32 * 52**3) / 12
    Wl = I / 30
    L = H_.empattement * 1000
    s_stat = P / 2 * L / 4 / Wl
    lim = 0.737 * 36 / 1.35   # EN 1993-1-9, détail 36, limite de fatigue à amplitude constante, gMf 1,35
    ds = 0.4 * s_stat         # variation +/-20 %
    r.update(long_W=Wl, long_max=2 * s_stat, long_s=235 / (2 * s_stat), long_ds=ds, long_lim=lim, long_nf=lim / ds)
    # 10. Jupe 304L 3 mm, 3 couronnes espacées de 225 mm (Rp0,2 200 MPa)
    # Le tas pousse à hauteur de la couronne basse : elle est comptée seule, avec tout l'effort.
    pj = p * H_.k_bourrage / ht / 1e6            # MPa
    s_p = (pj * 225**2 / 8) / (3**2 / 6)
    s_l = (500 * 225 / 4) / (200 * 3**2 / 6)     # choc local 500 N sur bande de 200 mm
    Fc = r["F_jupe"]
    s_c = (Fc * pi * 1090 / 6 / 4) / (8 * 40**2 / 6)
    s_g = Fc * 30 / (pi * 16**3 / 32)
    r.update(jupe_p=s_p, jupe_sp=200 / s_p, jupe_l=s_l, jupe_sl=200 / s_l, cour=s_c, cour_s=200 / s_c,
             galet=s_g, galet_s=210 / s_g)
    # 11. Durées
    km10 = d * H_.passages * 365 * 10
    tours = km10 / (pi * H_.D_roue)
    Fr = 0.6 * (1.2 * Qr + Fch)
    r.update(km_10ans=km10 / 1000, tours_10ans=tours / 1e6, L10=(19500 / Fr) ** 3)
    r.update(zinc_C4=70 / 4.2, zinc_C5=70 / 8.4)
    # 12. Fil de guidage, 100 mA, 72 mm entre fil et capteur
    r.update(B_uT=2e-7 * 0.100 / 0.072 * 1e6, pas_odo=1000 * pi * H_.D_roue / (4 * H_.z2))
    return r


if __name__ == "__main__":
    for k, v in calcul().items():
        print(f"{k:14s} {v:12.4g}")
    print("\nSensibilité (sécurité d'adhérence, doit rester > 1)")
    for nom, var in [("base", {}), ("rho 400", dict(rho=400.0)), ("rho 250", dict(rho=250.0)),
                     ("mu pneu 0,30", dict(mu_pneu=0.30)), ("mu pneu 0,50", dict(mu_pneu=0.50)),
                     ("masse 500", dict(masse=500.0)), ("repousse 0,20", dict(repousse=0.20)),
                     ("andain 0,50", dict(largeur_andain=0.50)),
                     ("sans butée ni bourrage", dict(phi=-pi / 2, k_bourrage=1.0))]:
        r = calcul({**H, **var})
        print(f"{nom:24s} s_adh={r['s_adh']:.2f} s_couple={r['s_couple']:.2f} Fres={r['F_res']:.0f} N")
