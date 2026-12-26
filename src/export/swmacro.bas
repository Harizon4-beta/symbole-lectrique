' ===================== Boite a outils (ne depend pas de la piece) =====================
' Longueurs recues en millimetres ; l'API de SolidWorks travaille en metres et en radians.
' Chaque fonction est essayee, mesuree (volume et centre de gravite), puis refaite autrement si le resultat differe.

Private Function U(ByVal s As String) As String
    ' {E9} -> caractere accentue : le fichier reste lisible quel que soit l'encodage
    Dim i As Long, j As Long, r As String
    i = 1
    Do While i <= Len(s)
        If Mid(s, i, 1) = "{" Then
            j = InStr(i, s, "}")
            r = r & ChrW(CLng("&H" & Mid(s, i + 1, j - i - 1)))
            i = j + 1
        Else
            r = r & Mid(s, i, 1)
            i = i + 1
        End If
    Loop
    U = r
End Function

Private Function Demarrer() As Boolean
    Dim modele As String
    On Error Resume Next
    modele = swApp.GetUserPreferenceStringValue(8)
    If modele <> "" Then Set Part = swApp.NewDocument(modele, 0, 0, 0)
    If Part Is Nothing Then Set Part = swApp.NewPart
    If Part Is Nothing Then
        swApp.SendMsgToUser2 U("Impossible de cr{E9}er une nouvelle pi{E8}ce. V{E9}rifiez le mod{E8}le de pi{E8}ce par d{E9}faut dans les options de SolidWorks."), 1, 2
        Exit Function
    End If
    Set SkM = Part.SketchManager
    Set FM = Part.FeatureManager
    Set SelM = Part.SelectionManager
    Set MU = swApp.GetMathUtility
    ' pas de fenetre a chaque cote pendant la macro ; les reglages sont remis a la fin
    Pref1 = swApp.GetUserPreferenceToggle(10): Pref2 = swApp.GetUserPreferenceToggle(100): Pref3 = swApp.GetUserPreferenceToggle(101)
    swApp.SetUserPreferenceToggle 10, False
    swApp.SetUserPreferenceToggle 100, False
    swApp.SetUserPreferenceToggle 101, True
    If Not (SkM.ActiveSketch Is Nothing) Then SkM.InsertSketch True
    TrouverPlans
    Demarrer = True
End Function

Private Sub TrouverPlans()
    ' noms des trois plans de base et de l'origine, quelle que soit la langue
    Dim F As Object, n As Long, z As Variant, o As Variant, i As Long, T As Object, prov(1 To 3) As String, tours As Long
    On Error Resume Next
    Set F = Part.FirstFeature
    Do While Not (F Is Nothing) And tours < 1000
        tours = tours + 1
        If F.GetTypeName2 = "RefPlane" And n < 3 Then
            n = n + 1
            prov(n) = F.Name
            Set T = Nothing
            Set T = F.GetSpecificFeature2.Transform
            If Not (T Is Nothing) Then
                o = Appliquer(T, 0, 0, 0): z = Appliquer(T, 0, 0, 1)
                If Abs(z(2) - o(2)) > 0.9 Then PlanBase(1) = F.Name
                If Abs(z(1) - o(1)) > 0.9 Then PlanBase(2) = F.Name
                If Abs(z(0) - o(0)) > 0.9 Then PlanBase(3) = F.Name
            End If
        End If
        If F.GetTypeName2 = "OriginProfileFeature" Then NomOrigine = F.Name
        Set F = F.GetNextFeature
    Loop
    If PlanBase(1) = "" Or PlanBase(2) = "" Or PlanBase(3) = "" Then
        For i = 1 To 3
            PlanBase(i) = prov(i)
        Next
    End If
End Sub

Private Function Appliquer(ByVal T As Object, ByVal x As Double, ByVal y As Double, ByVal z As Double) As Variant
    Dim a(2) As Double, v As Variant, p As Object
    a(0) = x: a(1) = y: a(2) = z
    v = a
    Set p = MU.CreatePoint(v)
    Set p = p.MultiplyTransform(T)
    Appliquer = p.ArrayData
End Function

Private Sub Terminer(ByVal vol As Double)
    Dim v As Double, x As Double, y As Double, z As Double, m As String
    On Error Resume Next
    swApp.SetUserPreferenceToggle 10, Pref1
    swApp.SetUserPreferenceToggle 100, Pref2
    swApp.SetUserPreferenceToggle 101, Pref3
    Part.ClearSelection2 True
    Part.ForceRebuild3 False
    Part.ShowNamedView2 "", 7
    Part.ViewZoomtofit2
    Mesurer v, x, y, z
    m = NbBon & U(" fonction(s) sur ") & NbTotal & U(" recr{E9}{E9}e(s) et conforme(s) {E0} la tablette.") & vbCrLf
    m = m & "Volume : " & Format(v * 1000000000#, "0.0") & U(" mm{B3} (tablette : ") & Format(vol, "0.0") & U(" mm{B3}).") & vbCrLf
    If Alertes <> "" Then m = m & vbCrLf & U("{C0} v{E9}rifier :") & vbCrLf & Alertes
    If Remarques <> "" Then m = m & vbCrLf & "Remarques :" & vbCrLf & Remarques
    swApp.SendMsgToUser2 Left(m, 1900), IIf(Alertes = "", 2, 1), 2
End Sub

Private Sub Remarque(ByVal s As String)
    Remarques = Remarques & "- " & U(s) & vbCrLf
End Sub

Private Sub Alerte(ByVal nom As String, ByVal s As String)
    Alertes = Alertes & "- " & nom & " : " & U(s) & vbCrLf
End Sub

' ---------- fonctions deja creees ----------

Private Function Derniere() As Object
    On Error Resume Next
    Set Derniere = Part.FeatureByPositionReverse(0)
End Function

Private Function Nouvelle() As Object
    ' derniere fonction de l'arbre, si elle vient d'etre creee
    Dim F As Object
    Set F = Derniere()
    If F Is Nothing Then Exit Function
    If F.Name <> NomAvant Then Set Nouvelle = F
End Function

Private Sub Reperer()
    Dim F As Object
    Set F = Derniere()
    NomAvant = ""
    If Not (F Is Nothing) Then NomAvant = F.Name
End Sub

Private Sub Retenir(ByVal F As Object, ByVal id As String, ByVal nom As String)
    On Error Resume Next
    If nom <> "" Then F.Name = nom
    NF = NF + 1
    ReDim Preserve Cle(1 To NF)
    ReDim Preserve NomF(1 To NF)
    Cle(NF) = id
    NomF(NF) = F.Name
End Sub

Private Function NomDe(ByVal id As String) As String
    Dim i As Long
    For i = NF To 1 Step -1
        If Cle(i) = id Then
            NomDe = NomF(i)
            Exit Function
        End If
    Next
End Function

Private Function Fonc(ByVal id As String) As Object
    On Error Resume Next
    If NomDe(id) <> "" Then Set Fonc = Part.FeatureByName(NomDe(id))
End Function

Private Function ChoisirFonc(ByVal F As Object, ByVal marque As Long) As Boolean
    On Error Resume Next
    If Not (F Is Nothing) Then ChoisirFonc = F.Select2(True, marque)
End Function

Private Sub Effacer(ByVal F As Object)
    On Error Resume Next
    If F Is Nothing Then Exit Sub
    Part.ClearSelection2 True
    F.Select2 False, 0
    Part.Extension.DeleteSelection2 0
    Part.ClearSelection2 True
End Sub

' ---------- mesure et essais ----------

Private Sub Mesurer(v As Double, x As Double, y As Double, z As Double)
    ' volume et moments de tous les corps
    Dim corps As Variant, p As Variant, c As Object, i As Long
    v = 0: x = 0: y = 0: z = 0
    On Error Resume Next
    corps = Part.GetBodies2(0, True)
    If Not IsArray(corps) Then Exit Sub
    For i = LBound(corps) To UBound(corps)
        Set c = corps(i)
        p = c.GetMassProperties(1)
        v = v + p(3)
        x = x + p(3) * p(0): y = y + p(3) * p(1): z = z + p(3) * p(2)
    Next
End Sub

Private Sub Attendre(ByVal dv As Double, ByVal gx As Double, ByVal gy As Double, ByVal gz As Double, ByVal tol As Double)
    ' volume ajoute ou enleve par la fonction qui suit, et centre de gravite de cette difference
    AttV = dv * 0.000000001: AttX = gx * 0.001: AttY = gy * 0.001: AttZ = gz * 0.001: AttTol = tol
    NV = 0: NG = 0: NT = 0
    AttTout = False
    NbTotal = NbTotal + 1
End Sub

Private Sub Bilan(ByVal dv As Double, ByVal gx As Double, ByVal gy As Double, ByVal gz As Double, ByVal tol As Double, ByVal corps As Long)
    ' comme Attendre, mais avec le centre de gravite de toute la piece et le nombre de corps
    Attendre dv, gx, gy, gz, tol
    AttTout = True
    AttCorps = corps
End Sub

Private Sub Temoin(ByVal x As Double, ByVal y As Double, ByVal z As Double)
    ' point par lequel une face ou une courbe doit passer une fois la fonction faite
    NT = NT + 1
    ReDim Preserve Tx(1 To NT)
    ReDim Preserve Ty(1 To NT)
    ReDim Preserve Tz(1 To NT)
    Tx(NT) = x * 0.001: Ty(NT) = y * 0.001: Tz(NT) = z * 0.001
End Sub

Private Function NbCorps() As Long
    Dim l As Variant
    On Error Resume Next
    l = Part.GetBodies2(0, True)
    If IsArray(l) Then NbCorps = UBound(l) - LBound(l) + 1
End Function

Private Function EcartTout(ByVal v As Double, ByVal x As Double, ByVal y As Double, ByVal z As Double) As Double
    Dim e As Double, i As Long
    e = Abs(v - V0 - AttV) / (AttTol * Abs(v) + 1E-15)
    If v > 1E-18 Then e = e + Sqr((x / v - AttX) ^ 2 + (y / v - AttY) ^ 2 + (z / v - AttZ) ^ 2) / (0.00002 + AttTol * Taille * 0.001)
    If NbCorps() <> AttCorps Then e = e + 5
    If AttTol < 0.01 Then
        For i = 1 To NT
            If Trouver(False, Tx(i), Ty(i), Tz(i)) Is Nothing Then e = e + 2
        Next
    End If
    EcartTout = e
End Function

Private Sub Viser(ByVal x As Double, ByVal y As Double, ByVal z As Double)
    ' point d'une arete ou d'une face a selectionner
    NV = NV + 1
    ReDim Preserve Vx(1 To NV)
    ReDim Preserve Vy(1 To NV)
    ReDim Preserve Vz(1 To NV)
    Vx(NV) = x * 0.001: Vy(NV) = y * 0.001: Vz(NV) = z * 0.001
End Sub

Private Sub Repeter(ByVal id As String)
    NG = NG + 1
    ReDim Preserve Gr(1 To NG)
    Gr(NG) = id
End Sub

Private Function Ecart() As Double
    ' 1 ou moins : conforme
    Dim v As Double, x As Double, y As Double, z As Double, d As Double, e As Double, a As Double, w As Double
    Mesurer v, x, y, z
    If AttTout Then
        Ecart = EcartTout(v, x, y, z)
        Exit Function
    End If
    d = v - V0
    a = Abs(AttV) + 1E-18
    w = Abs(d - AttV) / (AttTol * a + 0.00001 * Abs(v) + 1E-15)
    Ecart = w
    If Abs(d) < 1E-18 Then Exit Function
    e = Sqr((AttX - (x - X0) / d) ^ 2 + (AttY - (y - Y0) / d) ^ 2 + (AttZ - (z - Z0) / d) ^ 2) / (0.00005 + AttTol * Taille * 0.001 + 0.00001 * Abs(v) / a * Taille * 0.001)
    If e > w Then Ecart = e
End Function

Private Function Suite(ByVal k As Long, ByVal n As Long) As Boolean
    ' k-ieme essai parmi n variantes ; si aucune ne convient, la plus proche est refaite et signalee
    Dim ok As Boolean
    If k = 0 Then
        Mieux = -1: MieuxEcart = 1E+30
        Mesurer V0, X0, Y0, Z0
    End If
    Force = (k = n)
    If k < n Then
        Essai = k: ok = True
    ElseIf k = n And Mieux >= 0 Then
        Essai = Mieux: ok = True
    End If
    If ok Then
        Part.ClearSelection2 True
        Reperer
    End If
    Suite = ok
End Function

Private Function Juger(ByVal F As Object, ByVal id As String, ByVal nom As String) As Boolean
    Dim e As Double
    If F Is Nothing Then Exit Function
    e = Ecart()
    If e <= 1 Or Force Then
        Retenir F, id, U(nom)
        If e <= 1 Then
            NbBon = NbBon + 1
        Else
            Alerte U(nom), "le r{E9}sultat diff{E8}re de la tablette."
        End If
        Part.ClearSelection2 True
        Juger = True
        Exit Function
    End If
    If e < MieuxEcart Then
        MieuxEcart = e
        Mieux = Essai
    End If
    Effacer F
End Function

Private Sub Rater(ByVal nom As String)
    Alerte U(nom), "non cr{E9}{E9}e, {E0} faire {E0} la main."
    Part.ClearSelection2 True
End Sub

' ---------- selection par la position ----------

Private Function Trouver(ByVal arete As Boolean, ByVal x As Double, ByVal y As Double, ByVal z As Double) As Object
    ' face ou arete qui passe par le point (metres)
    Dim corps As Variant, l As Variant, q As Variant, c As Object, o As Object, i As Long, j As Long, d As Double, m As Double
    On Error Resume Next
    m = 0.00005
    corps = Part.GetBodies2(0, True)
    If Not IsArray(corps) Then Exit Function
    For i = LBound(corps) To UBound(corps)
        Set c = corps(i)
        If arete Then l = c.GetEdges Else l = c.GetFaces
        For j = LBound(l) To UBound(l)
            Set o = l(j)
            q = Empty
            q = o.GetClosestPointOn(x, y, z)
            If IsArray(q) Then
                d = Sqr((q(0) - x) ^ 2 + (q(1) - y) ^ 2 + (q(2) - z) ^ 2)
                If d < m Then
                    m = d
                    Set Trouver = o
                End If
            End If
        Next
    Next
End Function

Private Function ChoisirObjet(ByVal o As Object, ByVal marque As Long) As Boolean
    Dim t(0) As Object, v As Variant, s As Object, n As Long
    On Error Resume Next
    If o Is Nothing Then Exit Function
    n = SelM.GetSelectedObjectCount2(-1)
    Set s = SelM.CreateSelectData
    s.Mark = marque
    Set t(0) = o
    v = t
    Part.Extension.MultiSelect2 v, True, s
    If SelM.GetSelectedObjectCount2(-1) <= n Then o.Select4 True, s
    ChoisirObjet = SelM.GetSelectedObjectCount2(-1) > n
End Function

Private Function ChoisirCibles(ByVal arete As Boolean, ByVal marque As Long) As Long
    ' selectionne tout ce qui a ete vise ; rend le nombre d'elements introuvables
    Dim i As Long, n As Long
    For i = 1 To NV
        If Not ChoisirObjet(Trouver(arete, Vx(i), Vy(i), Vz(i)), marque) Then n = n + 1
    Next
    ChoisirCibles = n
End Function

Private Function ChoisirPlan(ByVal genre As Long, ByVal ref As String, ByVal x As Double, ByVal y As Double, ByVal z As Double, ByVal marque As Long) As Boolean
    ' genre : 1 face, 2 dessus, 3 droite, 4 plan de reference, 5 face de la piece
    On Error Resume Next
    If genre <= 3 Then
        ChoisirPlan = ChoisirFonc(Part.FeatureByName(PlanBase(genre)), marque)
    ElseIf genre = 4 Then
        ChoisirPlan = ChoisirFonc(Fonc(ref), marque)
    Else
        ChoisirPlan = ChoisirObjet(Trouver(False, x * 0.001, y * 0.001, z * 0.001), marque)
    End If
End Function

' ---------- esquisses ----------

Private Function Repere(ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal xx As Double, ByVal xy As Double, ByVal xz As Double, ByVal yx As Double, ByVal yy As Double, ByVal yz As Double) As Boolean
    ' repere de la tablette exprime dans l'esquisse ouverte ; faux si l'esquisse n'est pas dans le bon plan
    Dim T As Object, a As Variant, b As Variant, c As Variant
    On Error Resume Next
    wOx = ox * 0.001: wOy = oy * 0.001: wOz = oz * 0.001
    wXx = xx: wXy = xy: wXz = xz: wYx = yx: wYy = yy: wYz = yz
    Set T = Sk.ModelToSketchTransform
    If T Is Nothing Then Exit Function
    a = Appliquer(T, wOx, wOy, wOz)
    b = Appliquer(T, wOx + xx, wOy + xy, wOz + xz)
    c = Appliquer(T, wOx + yx, wOy + yy, wOz + yz)
    If Not (IsArray(a) And IsArray(b) And IsArray(c)) Then Exit Function
    If Abs(a(2)) > 0.000001 Or Abs(b(2)) > 0.000001 Or Abs(c(2)) > 0.000001 Then Exit Function
    sOx = a(0): sOy = a(1)
    sXx = b(0) - a(0): sXy = b(1) - a(1): sYx = c(0) - a(0): sYy = c(1) - a(1)
    Sens = IIf(sXx * sYy - sXy * sYx > 0, 1, -1)
    Repere = True
End Function

Private Function EsqDebut(ByVal t As Long, ByVal genre As Long, ByVal ref As String, ByVal px As Double, ByVal py As Double, ByVal pz As Double, ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal xx As Double, ByVal xy As Double, ByVal xz As Double, ByVal yx As Double, ByVal yy As Double, ByVal yz As Double) As Boolean
    Dim i As Long, P As Object, choisi As Boolean, ok As Boolean
    On Error Resume Next
    AvecRel = (t = 1)
    NP = 0: NS = 0
    For i = 0 To 1
        Part.ClearSelection2 True
        If i = 0 Then
            choisi = ChoisirPlan(genre, ref, px, py, pz, 0)
        Else
            Set P = PlanTroisPoints(ox, oy, oz, xx, xy, xz, yx, yy, yz)
            Part.ClearSelection2 True
            choisi = ChoisirFonc(P, 0)
        End If
        Reperer
        Set Sk = Nothing
        If choisi Then
            SkM.InsertSketch True
            Set Sk = SkM.ActiveSketch
        End If
        If Not (Sk Is Nothing) Then
            If Repere(ox, oy, oz, xx, xy, xz, yx, yy, yz) Then
                ok = True
                Exit For
            End If
            SkM.InsertSketch True
            Effacer Nouvelle()
        End If
    Next
    If ok Then
        SkM.DisplayWhenAdded = False
        SkM.AddToDB = True
    End If
    EsqDebut = ok
End Function

Private Sub Po(ByVal n As Long, ByVal x As Double, ByVal y As Double)
    NP = n
    ReDim Preserve Px(1 To n)
    ReDim Preserve Py(1 To n)
    ReDim Preserve Vu(1 To n)
    Px(n) = sOx + (x * sXx + y * sYx) * 0.001
    Py(n) = sOy + (x * sXy + y * sYy) * 0.001
    Vu(n) = False
End Sub

Private Sub Segment(ByVal n As Long, ByVal S As Object, ByVal c As Boolean, ByVal r As Double)
    NS = n
    ReDim Preserve Sg(1 To n)
    ReDim Preserve Ra(1 To n)
    Set Sg(n) = S
    Ra(n) = r
    If c Then S.ConstructionGeometry = True
End Sub

Private Sub Lg(ByVal n As Long, ByVal a As Long, ByVal b As Long, ByVal c As Boolean)
    Segment n, SkM.CreateLine(Px(a), Py(a), 0, Px(b), Py(b), 0), c, 0
End Sub

Private Sub Ar(ByVal n As Long, ByVal o As Long, ByVal a As Long, ByVal b As Long, ByVal c As Boolean)
    Segment n, SkM.CreateArc(Px(o), Py(o), 0, Px(a), Py(a), 0, Px(b), Py(b), 0, Sens), c, 0
End Sub

Private Sub Ce(ByVal n As Long, ByVal o As Long, ByVal r As Double, ByVal c As Boolean)
    Segment n, SkM.CreateCircleByRadius(Px(o), Py(o), 0, r * 0.001), c, r * 0.001
End Sub

Private Sub El(ByVal n As Long, ByVal o As Long, ByVal a As Long, ByVal b As Long, ByVal c As Boolean)
    ' ellipse : centre, bout du grand rayon, bout du petit
    Segment n, SkM.CreateEllipse(Px(o), Py(o), 0, Px(a), Py(a), 0, Px(b), Py(b), 0), c, 0
End Sub

Private Sub Ea(ByVal n As Long, ByVal o As Long, ByVal a As Long, ByVal b As Long, ByVal p1 As Long, ByVal p2 As Long, ByVal c As Boolean)
    Segment n, SkM.CreateEllipticalArc(Px(o), Py(o), 0, Px(a), Py(a), 0, Px(b), Py(b), 0, Px(p1), Py(p1), 0, Px(p2), Py(p2), 0, Sens), c, 0
End Sub

Private Sub Su(ByVal a As Long)
    ' point de passage de la spline qui suit
    NQ = NQ + 1
    ReDim Preserve Qp(1 To NQ)
    Qp(NQ) = a
End Sub

Private Sub Sp(ByVal n As Long, ByVal ferme As Boolean, ByVal c As Boolean)
    Dim d() As Double, v As Variant, i As Long, m As Long, S As Object
    On Error Resume Next
    If ferme Then Su Qp(1)
    m = NQ
    NQ = 0
    ReDim d(0 To 3 * m - 1)
    For i = 1 To m
        d(3 * i - 3) = Px(Qp(i))
        d(3 * i - 2) = Py(Qp(i))
        d(3 * i - 1) = 0
    Next
    v = d
    Set S = SkM.CreateSpline2(v, Not ferme)
    If S Is Nothing Then Set S = SkM.CreateSpline(v)
    Segment n, S, c, 0
End Sub

Private Sub Pt(ByVal a As Long)
    SkM.CreatePoint Px(a), Py(a), 0
End Sub

Private Sub Dr(ByVal x1 As Double, ByVal y1 As Double, ByVal x2 As Double, ByVal y2 As Double)
    ' trace direct, sans relations (lettres)
    Po 1, x1, y1
    Po 2, x2, y2
    SkM.CreateLine Px(1), Py(1), 0, Px(2), Py(2), 0
End Sub

Private Sub Cb(ByVal xc As Double, ByVal yc As Double, ByVal x1 As Double, ByVal y1 As Double, ByVal x2 As Double, ByVal y2 As Double, ByVal d As Long)
    Po 1, x1, y1
    Po 2, x2, y2
    Po 3, xc, yc
    SkM.CreateArc Px(3), Py(3), 0, Px(1), Py(1), 0, Px(2), Py(2), 0, Sens * d
End Sub

Private Function PtEsq(ByVal n As Long) As Object
    ' point de l'esquisse a l'emplacement du point n
    Dim i As Long, P As Object
    On Error Resume Next
    If Not IsArray(Pts) Then Exit Function
    For i = LBound(Pts) To UBound(Pts)
        Set P = Pts(i)
        If Abs(P.X - Px(n)) < 0.000001 And Abs(P.Y - Py(n)) < 0.000001 Then
            Set PtEsq = P
            Exit Function
        End If
    Next
End Function

Private Sub Fusion()
    ' les extremites confondues deviennent un seul point
    Dim i As Long
    On Error Resume Next
    SkM.AddToDB = False
    SkM.DisplayWhenAdded = True
    Sk.MergePoints 0.0000001
    Pts = Empty
    Pts = Sk.GetSketchPoints2
    For i = 1 To NP
        Vu(i) = Not (PtEsq(i) Is Nothing)
    Next
End Sub

Private Function Operande(ByVal a As Long) As Object
    ' positif : segment ; negatif : point
    If a > 0 Then
        Set Operande = Sg(a)
    ElseIf a < 0 Then
        Set Operande = PtEsq(-a)
    End If
End Function

Private Function SensHV(ByVal t As Long, ByVal h As Long, ByVal v As Long) As Long
    ' horizontal et vertical selon l'orientation que SolidWorks a donnee a l'esquisse ; 0 si elle est de biais
    If Abs(sXy) < 0.000001 Then
        SensHV = t
    ElseIf Abs(sXx) < 0.000001 Then
        SensHV = IIf(t = h, v, h)
    End If
End Function

Private Sub Rel(ByVal t As Long, ByVal a As Long, Optional ByVal b As Long = 0, Optional ByVal c As Long = 0)
    Dim v As Variant, o(2) As Object, u1(0) As Object, u2(1) As Object, n As Long, i As Long, R As Object, avant As Long, nom As String
    If Not AvecRel Then Exit Sub
    On Error Resume Next
    If t = 4 Or t = 5 Then t = SensHV(t, 4, 5)
    If t = 25 Or t = 26 Then t = SensHV(t, 25, 26)
    If t = 0 Then Exit Sub
    Set o(0) = Operande(a)
    n = 1
    If b <> 0 Then
        Set o(1) = Operande(b)
        n = 2
    End If
    If c <> 0 Then
        Set o(2) = Operande(c)
        n = 3
    End If
    For i = 0 To n - 1
        If o(i) Is Nothing Then Exit Sub
    Next
    Set u1(0) = o(0)
    Set u2(0) = o(0)
    Set u2(1) = o(1)
    If n = 1 Then v = u1
    If n = 2 Then v = u2
    If n = 3 Then v = o
    avant = Sk.RelationManager.GetRelationsCount(0)
    Set R = Sk.RelationManager.AddRelation(v, t)
    If Sk.RelationManager.GetRelationsCount(0) = avant Then
        Part.ClearSelection2 True
        For i = 0 To n - 1
            o(i).Select4 True, SelM.CreateSelectData
        Next
        Select Case t
            Case 4: nom = "sgHORIZONTAL2D"
            Case 5: nom = "sgVERTICAL2D"
            Case 6: nom = "sgTANGENT"
            Case 7: nom = "sgPARALLEL"
            Case 8: nom = "sgPERPENDICULAR"
            Case 9: nom = "sgCOINCIDENT"
            Case 11: nom = "sgSYMMETRIC"
            Case 12: nom = "sgATMIDDLE"
            Case 14: nom = "sgSAMELENGTH"
            Case 17: nom = "sgFIXED"
            Case 25: nom = "sgHORIZPOINTS2D"
            Case 26: nom = "sgVERTPOINTS2D"
            Case 27: nom = "sgCOLINEAR"
        End Select
        Part.SketchAddConstraints nom
        Part.ClearSelection2 True
    ElseIf Not (R Is Nothing) Then
        ' une relation de trop : on s'en passe
        If Sk.GetConstrainedStatus >= 4 Then Sk.RelationManager.DeleteRelation R
    End If
End Sub

Private Sub Origine(ByVal n As Long)
    ' accroche le point n a l'origine de la piece
    Dim P As Object, avant As Long
    If Not AvecRel Then Exit Sub
    On Error Resume Next
    If PtEsq(n) Is Nothing Then
        SkM.AddToDB = True
        SkM.CreatePoint Px(n), Py(n), 0
        SkM.AddToDB = False
        Pts = Sk.GetSketchPoints2
    End If
    Set P = PtEsq(n)
    If P Is Nothing Then Exit Sub
    avant = Sk.RelationManager.GetRelationsCount(0)
    Part.ClearSelection2 True
    P.Select4 True, SelM.CreateSelectData
    If Not Part.Extension.SelectByID2("Point1@" & NomOrigine, "EXTSKETCHPOINT", 0, 0, 0, True, 0, Nothing, 0) Then Part.Extension.SelectByID2 "", "EXTSKETCHPOINT", 0, 0, 0, True, 0, Nothing, 0
    Part.SketchAddConstraints "sgCOINCIDENT"
    Part.ClearSelection2 True
    If Sk.RelationManager.GetRelationsCount(0) = avant Then Rel 17, -n
End Sub

Private Sub Cote(ByVal t As Long, ByVal a As Long, ByVal b As Long, ByVal valeur As Double, ByVal x As Double, ByVal y As Double, Optional ByVal cx As Double = 0, Optional ByVal cy As Double = 0)
    ' t : 0 distance, 1 horizontale, 2 verticale, 3 angle, 4 rayon, 5 diametre ; (x, y) place du texte ; (cx, cy) sommet de l'angle
    Dim D As Object, k As Long, u As Double, v As Double, w As Double, m As Double, bon As Boolean, s As Object
    If Not AvecRel Then Exit Sub
    On Error Resume Next
    If t = 1 Or t = 2 Then
        t = SensHV(t, 1, 2)
        If t = 0 Then Exit Sub
    End If
    valeur = IIf(t = 3, valeur * 3.14159265358979 / 180, valeur * 0.001)
    For k = 0 To IIf(t = 3, 3, 0)
        If k > 0 Then
            w = x - cx: x = cx - (y - cy): y = cy + w
        End If
        u = wOx + (x * wXx + y * wYx) * 0.001: v = wOy + (x * wXy + y * wYy) * 0.001: w = wOz + (x * wXz + y * wYz) * 0.001
        Part.ClearSelection2 True
        Operande(a).Select4 True, SelM.CreateSelectData
        If b <> 0 Then Operande(b).Select4 True, SelM.CreateSelectData
        If SelM.GetSelectedObjectCount2(-1) < IIf(b <> 0, 2, 1) Then Exit For
        Set D = Nothing
        Select Case t
            Case 1: Set D = Part.AddHorizontalDimension2(u, v, w)
            Case 2: Set D = Part.AddVerticalDimension2(u, v, w)
            Case 4: Set D = Part.AddRadialDimension2(u, v, w)
            Case 5: Set D = Part.AddDiameterDimension2(u, v, w)
            Case Else: Set D = Part.AddDimension2(u, v, w)
        End Select
        Part.ClearSelection2 True
        If D Is Nothing Then Exit For
        m = D.GetDimension2(0).SystemValue
        bon = Abs(m - valeur) < 0.0000005
        If t >= 4 Then bon = bon Or Abs(m - 2 * valeur) < 0.0000005 Or Abs(2 * m - valeur) < 0.0000005
        If bon Then bon = (Sk.GetConstrainedStatus < 4)
        If bon Then Exit For
        Set s = SelM.CreateSelectData
        D.GetAnnotation.Select3 False, s
        Part.Extension.DeleteSelection2 0
    Next
    Part.ClearSelection2 True
End Sub

Private Sub Memo(ByVal axe As String, ByVal n As Long)
    ' ligne de l'esquisse qui servira d'axe
    On Error Resume Next
    NM = NM + 1
    ReDim Preserve MeAxe(1 To NM)
    ReDim Preserve MeSeg(1 To NM)
    ReDim Preserve MeEsq(1 To NM)
    MeAxe(NM) = axe
    MeSeg(NM) = Sg(n).GetName
    MeEsq(NM) = ""
End Sub

Private Function EsqFin(ByVal id As String, ByVal nom As String, ByVal t As Long) As Boolean
    ' ferme l'esquisse ; si les relations ont deplace la geometrie, elle est effacee pour etre refaite sans relations
    Dim i As Long, bon As Boolean, F As Object
    On Error Resume Next
    bon = True
    Pts = Empty
    Pts = Sk.GetSketchPoints2
    For i = 1 To NP
        If Vu(i) Then If PtEsq(i) Is Nothing Then bon = False
    Next
    For i = 1 To NS
        If Sg(i) Is Nothing Then
            bon = False
        ElseIf Ra(i) > 0 Then
            If Abs(Sg(i).GetLength - 6.28318530717959 * Ra(i)) > 0.00001 Then bon = False
        End If
    Next
    SkM.InsertSketch True
    Set F = Nouvelle()
    For i = 1 To NM
        If MeEsq(i) = "" Then MeEsq(i) = id
    Next
    If Not bon And t = 1 Then
        For i = 1 To NM
            If MeEsq(i) = id Then MeAxe(i) = ""
        Next
        Effacer F
        Exit Function
    End If
    If F Is Nothing Then
        Alerte U(nom), "esquisse non cr{E9}{E9}e."
    Else
        Retenir F, id, U(nom)
        If Not bon Then Alerte U(nom), "esquisse {E0} contr{F4}ler."
        If bon And t = 2 And NP > 0 Then Remarques = Remarques & "- " & U(nom) & U(" : trac{E9} exact, mais sans relations ni cotes.") & vbCrLf
    End If
    EsqFin = True
End Function

Private Sub EsqLettres(ByVal id As String, ByVal nom As String)
    ' fin d'un trace direct
    Dim F As Object
    On Error Resume Next
    NP = 0
    Fusion
    SkM.InsertSketch True
    Set F = Nouvelle()
    If F Is Nothing Then
        Alerte U(nom), "esquisse non cr{E9}{E9}e."
    Else
        Retenir F, id, U(nom)
    End If
End Sub

' ---------- plans et axes ----------

Private Function PlanTroisPoints(ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal xx As Double, ByVal xy As Double, ByVal xz As Double, ByVal yx As Double, ByVal yy As Double, ByVal yz As Double) As Object
    Dim F As Object, l As Variant, i As Long, P As Object, s As Object
    On Error Resume Next
    Part.ClearSelection2 True
    Reperer
    SkM.Insert3DSketch True
    SkM.AddToDB = True
    SkM.CreatePoint ox * 0.001, oy * 0.001, oz * 0.001
    SkM.CreatePoint ox * 0.001 + xx * 0.02, oy * 0.001 + xy * 0.02, oz * 0.001 + xz * 0.02
    SkM.CreatePoint ox * 0.001 + yx * 0.02, oy * 0.001 + yy * 0.02, oz * 0.001 + yz * 0.02
    SkM.AddToDB = False
    SkM.Insert3DSketch True
    Set F = Nouvelle()
    If F Is Nothing Then Exit Function
    l = F.GetSpecificFeature2.GetSketchPoints2
    Part.ClearSelection2 True
    For i = 0 To 2
        Set P = l(LBound(l) + i)
        Set s = SelM.CreateSelectData
        s.Mark = i
        P.Select4 True, s
    Next
    Reperer
    FM.InsertRefPlane 4, 0, 4, 0, 4, 0
    Set PlanTroisPoints = Nouvelle()
    Part.ClearSelection2 True
End Function

Private Function PlanBon(ByVal F As Object, ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal zx As Double, ByVal zy As Double, ByVal zz As Double) As Boolean
    Dim T As Object, i As Long, p As Variant
    On Error Resume Next
    Set T = F.GetSpecificFeature2.Transform
    If T Is Nothing Then Exit Function
    PlanBon = True
    For i = 0 To 2
        p = Appliquer(T, IIf(i = 1, 1, 0), IIf(i = 2, 1, 0), 0)
        If Abs((p(0) - ox * 0.001) * zx + (p(1) - oy * 0.001) * zy + (p(2) - oz * 0.001) * zz) > 0.000001 Then PlanBon = False
    Next
End Function

Private Sub Plan(ByVal id As String, ByVal nom As String, ByVal genre As Long, ByVal ref As String, ByVal px As Double, ByVal py As Double, ByVal pz As Double, ByVal d As Double, ByVal droit As Boolean, ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal xx As Double, ByVal xy As Double, ByVal xz As Double, ByVal yx As Double, ByVal yy As Double, ByVal yz As Double)
    Dim k As Long, F As Object
    On Error Resume Next
    NbTotal = NbTotal + 1
    If droit And Abs(d) > 0.000001 Then
        For k = 0 To 1
            Part.ClearSelection2 True
            Reperer
            ChoisirPlan genre, ref, px, py, pz, 0
            FM.InsertRefPlane 8 + IIf(k = 1, 256, 0), Abs(d) * 0.001, 0, 0, 0, 0
            Set F = Nouvelle()
            If Not (F Is Nothing) Then
                If PlanBon(F, ox, oy, oz, xy * yz - xz * yy, xz * yx - xx * yz, xx * yy - xy * yx) Then Exit For
                Effacer F
                Set F = Nothing
            End If
        Next
    End If
    If F Is Nothing Then Set F = PlanTroisPoints(ox, oy, oz, xx, xy, xz, yx, yy, yz)
    If F Is Nothing Then
        Rater nom
    Else
        Retenir F, id, U(nom)
        NbBon = NbBon + 1
    End If
    Part.ClearSelection2 True
End Sub

Private Sub Axe(ByVal id As String, ByVal genre As Long, ByVal px As Double, ByVal py As Double, ByVal pz As Double, ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal dx As Double, ByVal dy As Double, ByVal dz As Double)
    ' genre : 1 X, 2 Y, 3 Z, 4 arete, 5 cylindre, 6 position seule ; l'axe n'est construit que si une fonction en a besoin
    NA = NA + 1
    ReDim Preserve AxId(1 To NA)
    ReDim Preserve AxV(0 To NA * 10 + 9)
    AxId(NA) = id
    AxV(NA * 10 + 0) = genre
    AxV(NA * 10 + 1) = px * 0.001: AxV(NA * 10 + 2) = py * 0.001: AxV(NA * 10 + 3) = pz * 0.001
    AxV(NA * 10 + 4) = ox * 0.001: AxV(NA * 10 + 5) = oy * 0.001: AxV(NA * 10 + 6) = oz * 0.001
    AxV(NA * 10 + 7) = dx: AxV(NA * 10 + 8) = dy: AxV(NA * 10 + 9) = dz
End Sub

Private Function AxeBon(ByVal F As Object, ByVal i As Long) As Boolean
    Dim p As Variant, k As Long, a As Double, b As Double, c As Double, t As Double
    On Error Resume Next
    p = F.GetSpecificFeature2.GetRefAxisParams
    If Not IsArray(p) Then Exit Function
    AxeBon = True
    For k = 0 To 3 Step 3
        a = p(k) - AxV(i * 10 + 4): b = p(k + 1) - AxV(i * 10 + 5): c = p(k + 2) - AxV(i * 10 + 6)
        t = a * AxV(i * 10 + 7) + b * AxV(i * 10 + 8) + c * AxV(i * 10 + 9)
        If Sqr((a - t * AxV(i * 10 + 7)) ^ 2 + (b - t * AxV(i * 10 + 8)) ^ 2 + (c - t * AxV(i * 10 + 9)) ^ 2) > 0.000002 Then AxeBon = False
    Next
End Function

Private Function LigneAxe(ByVal i As Long) As Object
    ' esquisse 3D contenant une ligne sur l'axe
    Dim t As Double
    On Error Resume Next
    t = Taille * 0.001
    Part.ClearSelection2 True
    Reperer
    SkM.Insert3DSketch True
    SkM.AddToDB = True
    SkM.CreateLine AxV(i * 10 + 4) - t * AxV(i * 10 + 7), AxV(i * 10 + 5) - t * AxV(i * 10 + 8), AxV(i * 10 + 6) - t * AxV(i * 10 + 9), AxV(i * 10 + 4) + t * AxV(i * 10 + 7), AxV(i * 10 + 5) + t * AxV(i * 10 + 8), AxV(i * 10 + 6) + t * AxV(i * 10 + 9)
    SkM.AddToDB = False
    SkM.Insert3DSketch True
    Set LigneAxe = Nouvelle()
End Function

Private Function ChoisirLigne(ByVal i As Long, ByVal marque As Long) As Boolean
    Dim F As Object, l As Variant, s As Object
    On Error Resume Next
    Set F = Fonc("L" & AxId(i))
    If F Is Nothing Then
        Set F = LigneAxe(i)
        Retenir F, "L" & AxId(i), ""
    End If
    l = F.GetSpecificFeature2.GetSketchSegments
    Set s = SelM.CreateSelectData
    s.Mark = marque
    ChoisirLigne = l(LBound(l)).Select4(True, s)
End Function

Private Sub ConstruireAxe(ByVal id As String)
    Dim i As Long, k As Long, F As Object, g As Long, ok As Boolean
    On Error Resume Next
    If NomDe(id) <> "" Then Exit Sub
    For i = 1 To NA
        If AxId(i) = id Then Exit For
    Next
    If i > NA Then Exit Sub
    g = AxV(i * 10 + 0)
    For k = IIf(g = 6, 1, 0) To 1
        Part.ClearSelection2 True
        If k = 1 Then
            ok = ChoisirLigne(i, 0)
        ElseIf g <= 3 Then
            ok = ChoisirPlan(IIf(g = 3, 2, 1), "", 0, 0, 0, 0)
            If ok Then ok = ChoisirPlan(IIf(g = 2, 3, IIf(g = 1, 2, 3)), "", 0, 0, 0, 0)
        Else
            ok = ChoisirObjet(Trouver(g = 4, AxV(i * 10 + 1), AxV(i * 10 + 2), AxV(i * 10 + 3)), 0)
        End If
        If ok Then
            Reperer
            Part.InsertAxis2 True
            Set F = Nouvelle()
            If Not (F Is Nothing) Then
                If AxeBon(F, i) Or k = 1 Then
                    Retenir F, id, ""
                    Exit For
                End If
                Effacer F
            End If
        End If
    Next
    Part.ClearSelection2 True
End Sub

Private Sub AxePlans(ByVal id As String, ByVal g1 As Long, ByVal r1 As String, ByVal x1 As Double, ByVal y1 As Double, ByVal z1 As Double, ByVal g2 As Long, ByVal r2 As String, ByVal x2 As Double, ByVal y2 As Double, ByVal z2 As Double)
    ' axe a l'intersection de deux plans
    Dim F As Object
    On Error Resume Next
    Part.ClearSelection2 True
    If ChoisirPlan(g1, r1, x1, y1, z1, 0) Then
        If ChoisirPlan(g2, r2, x2, y2, z2, 0) Then
            Reperer
            Part.InsertAxis2 True
            Set F = Nouvelle()
            If Not (F Is Nothing) Then
                If AxeBon(F, NA) Then
                    Retenir F, id, ""
                Else
                    Effacer F
                End If
            End If
        End If
    End If
    Part.ClearSelection2 True
End Sub

Private Sub AxeRef(ByVal id As String, ByVal nom As String)
    ' axe de reference voulu pour lui-meme
    On Error Resume Next
    NbTotal = NbTotal + 1
    ConstruireAxe id
    If Fonc(id) Is Nothing Then
        Rater nom
    Else
        Retenir Fonc(id), id, U(nom)
        NbBon = NbBon + 1
    End If
End Sub

Private Function HeliceBonne(ByVal F As Object) As Long
    ' 1 : passe par les temoins ; 0 : non ; -1 : inverifiable
    Dim l As Variant, q As Variant, i As Long, j As Long, d As Double, m As Double, vus As Long, rate As Boolean
    On Error Resume Next
    HeliceBonne = -1
    l = F.GetSpecificFeature2.GetSegments
    If Not IsArray(l) Then Exit Function
    For i = 1 To NT
        m = 1
        For j = LBound(l) To UBound(l)
            q = Empty
            q = l(j).GetClosestPointOn(Tx(i), Ty(i), Tz(i))
            If IsArray(q) Then
                d = Sqr((q(0) - Tx(i)) ^ 2 + (q(1) - Ty(i)) ^ 2 + (q(2) - Tz(i)) ^ 2)
                If d < m Then m = d
                vus = vus + 1
            End If
        Next
        If m > 0.00005 Then rate = True
    Next
    If vus > 0 Then HeliceBonne = IIf(rate, 0, 1)
End Function

Private Sub Helice(ByVal id As String, ByVal nom As String, ByVal esq As String, ByVal pas As Double, ByVal tours As Double, ByVal haut As Double, ByVal depart As Double, ByVal horaire As Boolean, ByVal inverse As Boolean, ByVal cone As Double, ByVal versDehors As Boolean)
    ' le sens et l'angle de depart dependent du repere de l'esquisse : on essaie jusqu'a passer par les temoins
    Dim k As Long, F As Object, r As Long, a As Double
    On Error Resume Next
    NbTotal = NbTotal + 1
    For k = 0 To 15
        Part.ClearSelection2 True
        Reperer
        ChoisirFonc Fonc(esq), 0
        a = depart + (k \ 4) * 90
        Do While a >= 360
            a = a - 360
        Loop
        Part.InsertHelix inverse Xor (k Mod 2 = 1), horaire Xor ((k \ 2) Mod 2 = 1), cone > 0, versDehors, 0, haut * 0.001, pas * 0.001, tours, cone * 3.14159265358979 / 180, a * 3.14159265358979 / 180
        Set F = Nouvelle()
        If Not (F Is Nothing) Then
            r = HeliceBonne(F)
            If r <> 0 Then Exit For
            Effacer F
            Set F = Nothing
        End If
    Next
    If F Is Nothing Then
        Rater nom
    Else
        Retenir F, id, U(nom)
        NbBon = NbBon + 1
        If r < 0 Then Remarques = Remarques & "- " & U(nom) & U(" : v{E9}rifiez le sens et le d{E9}part.") & vbCrLf
    End If
    Part.ClearSelection2 True
    NT = 0
End Sub

Private Function ChoisirAxe(ByVal id As String, ByVal marque As Long, ByVal facon As Long) As Boolean
    ' facon : 0 ligne de l'esquisse si elle existe, 1 axe de reference, 2 ligne d'une esquisse 3D
    Dim i As Long
    On Error Resume Next
    If facon = 0 Then
        For i = 1 To NM
            If MeAxe(i) = id Then
                If Part.Extension.SelectByID2(MeSeg(i) & "@" & NomDe(MeEsq(i)), "EXTSKETCHSEGMENT", 0, 0, 0, True, marque, Nothing, 0) Then
                    ChoisirAxe = True
                    Exit Function
                End If
            End If
        Next
    End If
    If facon < 2 Then
        ChoisirAxe = ChoisirFonc(Fonc(id), marque)
        Exit Function
    End If
    For i = 1 To NA
        If AxId(i) = id Then ChoisirAxe = ChoisirLigne(i, marque)
    Next
End Function

' ---------- fonctions ----------

Private Sub Extrusion(ByVal id As String, ByVal nom As String, ByVal esq As String, ByVal enleve As Boolean, ByVal fin As String, ByVal d1 As Double, ByVal d2 As Double, ByVal dep As Double, ByVal depExt As Boolean, ByVal depart As Double, ByVal joindre As Boolean)
    ' fin : "borgne", "milieu", "tout", "deux", "surface" ; dep : depouille en degres ; depart : distance entre l'esquisse et le debut
    Dim k As Long, n As Long, F As Object, seul As Boolean, t1 As Long, t2 As Long, a As Double, inv As Boolean, ex As Boolean, fd As Boolean
    On Error Resume Next
    n = 2
    If dep > 0 Then n = n * 2
    If depart > 0 Then n = n * 2
    seul = True
    a = dep * 3.14159265358979 / 180
    If a = 0 Then a = 0.0174532925199433
    Select Case fin
        Case "borgne": t1 = 0
        Case "milieu": t1 = 6
        Case "tout": t1 = 1
        Case "deux": t1 = 1: t2 = 1: seul = False
        Case "surface": t1 = 4
    End Select
    If fin = "milieu" And dep > 0 Then
        t1 = 0: d1 = d1 / 2: d2 = d1: seul = False
    ElseIf d2 > 0 Then
        seul = False
    End If
    Do While Suite(k, n)
        inv = (Essai Mod 2 = 1)
        ex = depExt: fd = False
        If dep > 0 Then
            If (Essai \ 2) Mod 2 = 1 Then ex = Not ex
            If depart > 0 Then fd = ((Essai \ 4) Mod 2 = 1)
        ElseIf depart > 0 Then
            fd = ((Essai \ 2) Mod 2 = 1)
        End If
        ChoisirFonc Fonc(esq), 0
        If fin = "surface" Then ChoisirCibles False, 1
        Set F = Nothing
        If enleve Then
            Set F = FM.FeatureCut4(seul, False, inv, t1, t2, d1 * 0.001, d2 * 0.001, dep > 0, dep > 0 And Not seul, ex, Not ex, a, a, False, False, False, False, False, True, True, True, True, False, IIf(depart > 0, 3, 0), depart * 0.001, fd, False)
        Else
            Set F = FM.FeatureExtrusion3(seul, False, inv, t1, t2, d1 * 0.001, d2 * 0.001, dep > 0, dep > 0 And Not seul, ex, Not ex, a, a, False, False, False, False, joindre, True, True, IIf(depart > 0, 3, 0), depart * 0.001, fd)
        End If
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Revolution(ByVal id As String, ByVal nom As String, ByVal esq As String, ByVal enleve As Boolean, ByVal ax As String, ByVal angle As Double, ByVal milieu As Boolean, ByVal joindre As Boolean)
    Dim k As Long, F As Object, facon As Long, a As Double
    On Error Resume Next
    a = angle * 3.14159265358979 / 180
    Do While Suite(k, 6)
        facon = Essai \ 2
        If facon = 1 Then ConstruireAxe ax
        If facon = 2 Then ChoisirAxe ax, 0, 2
        Part.ClearSelection2 True
        ChoisirFonc Fonc(esq), 0
        Set F = Nothing
        If ChoisirAxe(ax, 16, facon) Then Set F = FM.FeatureRevolve2(True, True, False, enleve, Essai Mod 2 = 1, False, IIf(milieu And angle < 359.999, 6, 0), 0, a, 0, False, False, 0.01, 0.01, 0, 0, 0, joindre, True, True)
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Balayage(ByVal id As String, ByVal nom As String, ByVal profil As String, ByVal chemin As String, ByVal enleve As Boolean, ByVal joindre As Boolean, ByVal rond As Double)
    ' rond : diametre du profil circulaire, 0 si le profil est une esquisse
    Dim k As Long, F As Object, al As Long
    On Error Resume Next
    Do While Suite(k, 2)
        al = IIf(Essai = 0, 10, 0)
        If rond = 0 Then ChoisirFonc Fonc(profil), 1
        ChoisirFonc Fonc(chemin), 4
        Set F = Nothing
        If enleve Then
            Set F = FM.InsertCutSwept5(False, False, 0, False, False, 0, 0, False, 0, 0, 0, al, True, True, 0, True, True, True, False, rond > 0, rond * 0.001, 0)
        Else
            Set F = FM.InsertProtrusionSwept4(False, False, 0, False, False, 0, 0, False, 0, 0, 0, al, joindre, True, True, 0, True, rond > 0, rond * 0.001, 0)
        End If
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Lissage(ByVal id As String, ByVal nom As String, ByVal enleve As Boolean, ByVal joindre As Boolean)
    ' profils donnes par Repeter
    Dim k As Long, i As Long, F As Object
    On Error Resume Next
    Do While Suite(k, 1)
        For i = 1 To NG
            ChoisirFonc Fonc(Gr(i)), 1
        Next
        Set F = Nothing
        If enleve Then
            Set F = FM.InsertCutBlend(False, True, False, 1, 0, 0, False, 0, 0, 0, True, True)
        Else
            Set F = FM.InsertProtrusionBlend2(False, True, False, 1, 0, 0, 1, 1, True, True, False, 0, 0, 0, joindre, True, True, 0)
        End If
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Conge(ByVal id As String, ByVal nom As String, ByVal r As Double)
    Dim k As Long, F As Object, z As Variant, perdu As Long
    On Error Resume Next
    z = 0
    Do While Suite(k, 2)
        perdu = ChoisirCibles(True, 1)
        Set F = Nothing
        Set F = FM.FeatureFillet3(IIf(Essai = 0, 195, 67), r * 0.001, r * 0.001, 0, 0, 0, 0, z, z, z, z, z, z, z)
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then
            If perdu > 0 Then Alerte U(nom), perdu & " ar{EA}te(s) introuvable(s)."
            Exit Sub
        End If
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Chanfrein(ByVal id As String, ByVal nom As String, ByVal deux As Boolean, ByVal d1 As Double, ByVal d2 As Double, ByVal angle As Double)
    Dim k As Long, F As Object, perdu As Long
    On Error Resume Next
    Do While Suite(k, 2)
        perdu = ChoisirCibles(True, 0)
        Set F = Nothing
        Set F = FM.InsertFeatureChamfer(4 + Essai, IIf(deux, 2, 1), d1 * 0.001, angle * 3.14159265358979 / 180, IIf(deux, d2, 0) * 0.001, 0, 0, 0)
        If Juger(F, id, nom) Then
            If perdu > 0 Then Alerte U(nom), perdu & " ar{EA}te(s) introuvable(s)."
            Exit Sub
        End If
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Coque(ByVal id As String, ByVal nom As String, ByVal t As Double, ByVal dehors As Boolean)
    Dim k As Long
    On Error Resume Next
    Do While Suite(k, 2)
        ChoisirCibles False, 1 - Essai
        Part.InsertFeatureShell t * 0.001, dehors
        If Juger(Nouvelle(), id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Function ChoisirSources(ByVal corps As Boolean, ByVal marque As Long) As Boolean
    ' fonctions a repeter, ou tous les corps
    Dim i As Long, l As Variant
    On Error Resume Next
    ChoisirSources = True
    If corps Then
        l = Part.GetBodies2(0, True)
        For i = LBound(l) To UBound(l)
            If Not ChoisirObjet(l(i), 256) Then ChoisirSources = False
        Next
    Else
        For i = 1 To NG
            If Not ChoisirFonc(Fonc(Gr(i)), marque) Then ChoisirSources = False
        Next
    End If
End Function

Private Sub RepetLin(ByVal id As String, ByVal nom As String, ByVal corps As Boolean, ByVal a1 As String, ByVal n1 As Long, ByVal p1 As Double, ByVal a2 As String, ByVal n2 As Long, ByVal p2 As Double)
    Dim k As Long, F As Object, g As Boolean
    On Error Resume Next
    ConstruireAxe a1
    If a2 <> "" Then ConstruireAxe a2
    Do While Suite(k, 8)
        g = (Essai >= 4)
        If a2 <> "" Or (Essai \ 2) Mod 2 = 0 Then
            ChoisirAxe a1, 1, 1
            If a2 <> "" Then ChoisirAxe a2, 2, 1
            ChoisirSources corps, 4
            Set F = Nothing
            Set F = FM.FeatureLinearPattern5(n1, p1 * 0.001, n2, p2 * 0.001, Essai Mod 2 = 1, (Essai \ 2) Mod 2 = 1, "NULL", "NULL", g, False, False, False, False, False, True, True, False, False, 0, 0, False, False)
            If Juger(F, id, nom) Then Exit Sub
        End If
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub RepetCirc(ByVal id As String, ByVal nom As String, ByVal corps As Boolean, ByVal ax As String, ByVal n As Long, ByVal angle As Double)
    ' angle : 360 pour un tour complet, sinon angle entre la premiere et la derniere
    Dim k As Long, F As Object
    On Error Resume Next
    ConstruireAxe ax
    Do While Suite(k, 4)
        ChoisirSources corps, 4
        ChoisirAxe ax, 1, 1
        Set F = Nothing
        Set F = FM.FeatureCircularPattern5(n, angle * 3.14159265358979 / 180, Essai Mod 2 = 1, "NULL", Essai >= 2, True, False, False, False, False, 1, 6.28318530717959, "NULL", False)
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Symetrie(ByVal id As String, ByVal nom As String, ByVal corps As Boolean, ByVal genre As Long, ByVal ref As String, ByVal px As Double, ByVal py As Double, ByVal pz As Double)
    Dim k As Long, F As Object
    On Error Resume Next
    Do While Suite(k, 2)
        ChoisirSources corps, 1
        ChoisirPlan genre, ref, px, py, pz, 2
        Set F = Nothing
        Set F = FM.InsertMirrorFeature2(corps, Essai = 1, corps, False, 1)
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub RepetEsq(ByVal id As String, ByVal nom As String, ByVal esq As String, ByVal centre As Boolean)
    ' repetition pilotee par les points d'une esquisse
    Dim k As Long, F As Object
    On Error Resume Next
    Do While Suite(k, 4)
        ChoisirSources False, 4
        ChoisirFonc Fonc(esq), IIf(Essai < 2, 64, 1)
        Set F = Nothing
        Set F = FM.FeatureSketchDrivenPattern(centre, Essai Mod 2 = 1)
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Depouille(ByVal id As String, ByVal nom As String, ByVal genre As Long, ByVal ref As String, ByVal px As Double, ByVal py As Double, ByVal pz As Double, ByVal angle As Double, ByVal inverse As Boolean)
    Dim k As Long, F As Object
    On Error Resume Next
    Do While Suite(k, 2)
        ChoisirPlan genre, ref, px, py, pz, 1
        ChoisirCibles False, 2
        Set F = Nothing
        Set F = FM.InsertMultiFaceDraft(angle * 3.14159265358979 / 180, inverse Xor (Essai = 1), False, 0, False, False)
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Function CorpsVise(ByVal i As Long) As Object
    ' corps dont une face passe par le point vise
    On Error Resume Next
    Set CorpsVise = Trouver(False, Vx(i), Vy(i), Vz(i)).GetBody
End Function

Private Sub ChoisirCorps(ByVal marque As Long)
    Dim i As Long
    For i = 1 To NV
        ChoisirObjet CorpsVise(i), marque
    Next
End Sub

Private Sub Echelle(ByVal id As String, ByVal nom As String, ByVal centre As Long, ByVal facteur As Double)
    ' centre : 0 centre de gravite, 1 origine
    Dim k As Long, F As Object, l As Variant, i As Long
    On Error Resume Next
    Do While Suite(k, 2)
        If Essai = 1 Then
            l = Part.GetBodies2(0, True)
            For i = LBound(l) To UBound(l)
                ChoisirObjet l(i), 1
            Next
        End If
        Set F = Nothing
        Set F = FM.InsertScale(centre, True, facteur, facteur, facteur)
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Combiner(ByVal id As String, ByVal nom As String, ByVal genre As Long)
    ' genre : 15901 commun, 15902 soustraire le reste du premier corps, 15903 ajouter
    Dim k As Long, F As Object, t() As Object, v As Variant, i As Long, d As Long, principal As Object
    On Error Resume Next
    Do While Suite(k, 2)
        d = IIf(genre = 15902 Or Essai = 1, 1, 0)
        Set principal = Nothing
        If d = 1 Then Set principal = CorpsVise(1)
        ReDim t(0 To NV - 1 - d)
        For i = 1 + d To NV
            Set t(i - 1 - d) = CorpsVise(i)
        Next
        v = t
        Set F = Nothing
        Set F = FM.InsertCombineFeature(genre, principal, v)
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Deplacer(ByVal id As String, ByVal nom As String, ByVal dx As Double, ByVal dy As Double, ByVal dz As Double, ByVal ox As Double, ByVal oy As Double, ByVal oz As Double, ByVal ax As Double, ByVal ay As Double, ByVal az As Double, ByVal bx As Double, ByVal by As Double, ByVal bz As Double, ByVal copier As Boolean)
    ' translation, et rotation autour d'un point : deux ordres d'angles possibles, dans les deux sens
    Dim k As Long, F As Object, r As Double
    On Error Resume Next
    Do While Suite(k, 4)
        r = IIf(Essai Mod 2 = 1, -1, 1) * 3.14159265358979 / 180
        ChoisirCorps 1
        Set F = Nothing
        Set F = FM.InsertMoveCopyBody2(dx * 0.001, dy * 0.001, dz * 0.001, 0, ox * 0.001, oy * 0.001, oz * 0.001, r * IIf(Essai < 2, ax, bx), r * IIf(Essai < 2, ay, by), r * IIf(Essai < 2, az, bz), copier, 1)
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub OterCorps(ByVal id As String, ByVal nom As String, ByVal garder As Boolean)
    Dim k As Long, F As Object
    On Error Resume Next
    Do While Suite(k, 2)
        ChoisirCorps Essai
        Set F = Nothing
        Set F = FM.InsertDeleteBody2(garder)
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Fractionner(ByVal id As String, ByVal nom As String, ByVal genre As Long, ByVal ref As String, ByVal px As Double, ByVal py As Double, ByVal pz As Double, ByVal jeter As Boolean)
    ' jeter : ne garder qu'un cote du plan
    Dim k As Long, F As Object, v As Variant, o() As Object, c() As String, vo As Variant, vc As Variant, r As Long
    On Error Resume Next
    Do While Suite(k, 2)
        ChoisirPlan genre, ref, px, py, pz, 0
        Set F = Nothing
        If jeter Then
            Set F = FM.InsertCutSurface(Essai = 1, 0, False, True, Nothing, r)
        ElseIf Essai = 0 Then
            v = Empty
            v = FM.PreSplitBody2
            If IsArray(v) Then
                ReDim o(LBound(v) To UBound(v))
                ReDim c(LBound(v) To UBound(v))
                vo = o
                vc = c
                Set F = FM.PostSplitBody2(v, False, vo, vc, "")
            End If
        End If
        If F Is Nothing Then Set F = Nouvelle()
        If Juger(F, id, nom) Then Exit Sub
        k = k + 1
    Loop
    Rater nom
End Sub

Private Sub Filetage(ByVal id As String, ByVal nom As String, ByVal dia As Double, ByVal lon As Double, ByVal note As String)
    ' filetage cosmetique : ne change pas le volume
    Dim F As Object, k As Long
    On Error Resume Next
    For k = 0 To 1
        Part.ClearSelection2 True
        Reperer
        Set F = Nothing
        If ChoisirCibles(True, 1 - k) = 0 Then
            Set F = FM.InsertCosmeticThread3(-2, "", "", dia * 0.001, 0, lon * 0.001, U(note))
            If F Is Nothing Then Set F = FM.InsertCosmeticThread2(0, dia * 0.001, lon * 0.001, U(note))
        End If
        If Not (F Is Nothing) Then Exit For
    Next
    If F Is Nothing Then
        Rater nom
    Else
        Retenir F, id, U(nom)
        NbBon = NbBon + 1
    End If
    Part.ClearSelection2 True
End Sub
