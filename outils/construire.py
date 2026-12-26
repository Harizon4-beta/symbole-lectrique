#!/usr/bin/env python3
"""Construit le mod FS25_HerseRotative6m (i3d, XML) puis le zip.  Usage : python3 construire.py"""
import os
import re
import zipfile
import modele
from modele import ANG_BAS, ANG_HAUT, Y_BAS, Y_HAUT, REMONTE, BEQ_AR

ICI = os.path.dirname(os.path.abspath(__file__))
MOD = os.path.join(ICI, "..", "FS25_HerseRotative6m")
ZIP = os.path.join(ICI, "..", "FS25_HerseRotative6m.zip")


def rotors():
    o = []
    for cote, s in (("Gauche", 0), ("Droite", 1)):
        for i in range(12):
            sens = -1 if (i + s) % 2 else 1
            o.append(f'            <animationNode node="rotor{cote}{i + 1:02d}" class="RotationAnimation" rotSpeed="{sens * 1800}" rotAxis="2" turnOnFadeTime="2" turnOffFadeTime="3"/>')
    return "\n".join(o)


def roues():
    o = []
    for cote in ("Gauche", "Droite"):
        for k in (1, 2):
            o.append(f'''                    <wheel isLeft="{'true' if cote == 'Gauche' else 'false'}">
                        <physics repr="roue{cote}{k}" driveNode="rouleau{cote}{k}" radius="0.25" width="1.4" mass="0.15" restLoad="0.7" suspTravel="0.05" initialCompression="60" spring="60" damper="50" brakeFactor="0" frictionScale="0.8" tireType="offRoad" supportsWheelSink="false"/>
                    </wheel>''')
    return "\n".join(o)


def vehicule():
    zones = "\n".join(f'''            <workArea type="cultivator" functionName="processCultivatorArea" needsSetIsTurnedOn="true">
                <area startNode="travail{c}Debut" widthNode="travail{c}Largeur" heightNode="travail{c}Hauteur"/>
                <groundReferenceNode index="{i}"/>
                <onlyActiveWhenLowered value="true"/>
                <folding minLimit="0" maxLimit="0.1"/>
            </workArea>''' for i, c in ((1, "Gauche"), (2, "Droite")))
    return f'''<?xml version="1.0" encoding="utf-8" standalone="no"?>
<vehicle type="herseRotativeRelevage">
    <annotation>Mod non officiel, modele 3D original.</annotation>

    <storeData>
        <name>$l10n_herse_nom</name>
        <specs>
            <neededPower maxPower="400">220</neededPower>
            <workingWidth>6</workingWidth>
        </specs>
        <functions>
            <function>$l10n_herse_fonction</function>
        </functions>
        <image>store_herseRotative6m.dds</image>
        <price>38500</price>
        <lifetime>600</lifetime>
        <rotation>0</rotation>
        <brand>KUHN</brand>
        <category>powerHarrows</category>
        <shopTranslationOffset>0 0 0</shopTranslationOffset>
        <shopRotationOffset>0 0 0</shopRotationOffset>
        <shopFoldingState>1</shopFoldingState>
    </storeData>

    <base>
        <typeDesc>$l10n_herse_type</typeDesc>
        <filename>herseRotative6m.i3d</filename>
        <size width="3.1" length="2.8" height="3.5" lengthOffset="-0.25"/>
        <speedLimit value="12"/>
        <components>
            <component centerOfMass="0 0.75 -0.05" solverIterationCount="20" mass="1300"/>
            <component centerOfMass="1.0 -0.42 -0.25" solverIterationCount="20" mass="1100"/>
            <component centerOfMass="-1.0 -0.42 -0.25" solverIterationCount="20" mass="1100"/>
            <joint component1="1" component2="2" node="charniereGauche" rotLimit="0 0 0" transLimit="0 0 0"/>
            <joint component1="1" component2="3" node="charniereDroite" rotLimit="0 0 0" transLimit="0 0 0"/>
        </components>
        <schemaOverlay attacherJointPosition="0 0" name="IMPLEMENT"/>
        <mapHotspot type="TOOL"/>
    </base>

    <wheels>
        <wheelConfigurations>
            <wheelConfiguration name="$l10n_configuration_valueDefault" price="0" hasSurfaceSounds="false">
                <wheels>
{roues()}
                </wheels>
            </wheelConfiguration>
        </wheelConfigurations>
    </wheels>

    <attachable allowFoldingWhileLowered="false">
        <inputAttacherJointConfigurations>
            <inputAttacherJointConfiguration>
                <inputAttacherJoint node="attacherJoint" topReferenceNode="topReferenceNode" jointType="implement" upperRotLimitScale="0 0 0" lowerRotLimitScale="0 0 1" lowerTransLimitScale="0 1 0" upperRotationOffset="4">
                    <distanceToGround lower="0.62" upper="1.2"/>
                    <bottomArm categories="3" ballType="1"/>
                </inputAttacherJoint>
            </inputAttacherJointConfiguration>
        </inputAttacherJointConfigurations>
        <support animationName="bequilles"/>
    </attachable>

    <!-- L'option du magasin : relevage arriere 3 points pour accrocher un semoir -->
    <attacherJoints>
        <attacherJointConfigurations title="$l10n_herse_option">
            <attacherJointConfiguration name="$l10n_herse_sans" price="0"/>
            <attacherJointConfiguration name="$l10n_herse_avec" price="2900" isDefault="true">
                <attacherJoint node="attacherJointBack" jointType="implement" moveTime="1.5">
                    <rotationNode node="relevageBras" lowerRotation="{ANG_BAS:.3f} 0 0" upperRotation="{ANG_HAUT:.3f} 0 0" startRotation="{ANG_BAS:.3f} 0 0"/>
                    <rotationNode2 node="relevageCrochets" lowerRotation="{-ANG_BAS:.3f} 0 0" upperRotation="{-ANG_HAUT:.3f} 0 0"/>
                    <distanceToGround lower="{Y_BAS}" upper="{Y_HAUT}"/>
                    <topArm baseNode="troisiemePoint" filename="$data/shared/assets/upperLinks/walterscheidSO_65_660.xml" zScale="-1" toggleVisibility="true"/>
                    <schema position="1 0" rotation="0" invertX="false"/>
                </attacherJoint>
                <objectChange node="relevageArriere" visibilityActive="true" visibilityInactive="false"/>
            </attacherJointConfiguration>
        </attacherJointConfigurations>
    </attacherJoints>

    <cylindered>
        <movingParts>
            <movingPart node="verinGauche" referencePoint="verinRefGauche" referenceFrame="herse_main_component1" isActiveDirty="true" maxUpdateDistance="60">
                <translatingPart node="tigeGauche"/>
            </movingPart>
            <movingPart node="verinDroite" referencePoint="verinRefDroite" referenceFrame="herse_main_component1" isActiveDirty="true" maxUpdateDistance="60">
                <translatingPart node="tigeDroite"/>
            </movingPart>
            <movingPart node="relevageBrasHaut" referencePoint="relevageBrasHautRef" referenceFrame="herse_main_component1" isActiveDirty="true" maxUpdateDistance="60"/>
        </movingParts>
    </cylindered>

    <animations>
        <animation name="repliageGauche">
            <part node="charniereGauche" startTime="0" endTime="9" startRot="0 0 0" endRot="0 0 90"/>
        </animation>
        <animation name="repliageDroite">
            <part node="charniereDroite" startTime="0" endTime="9" startRot="0 0 0" endRot="0 0 -90"/>
        </animation>
        <animation name="bequilles">
            <part node="bequillesAvant" startTime="0" endTime="0.8" startTrans="0 {REMONTE} 0" endTrans="0 0 0"/>
            <part node="bequilleArGauche" startTime="0" endTime="0.8" startTrans="{-BEQ_AR[0]:.4f} {BEQ_AR[1]:.4f} 0" endTrans="0 0 0"/>
            <part node="bequilleArDroite" startTime="0" endTime="0.8" startTrans="{BEQ_AR[0]:.4f} {BEQ_AR[1]:.4f} 0" endTrans="0 0 0"/>
        </animation>
    </animations>

    <foldable>
        <foldingConfigurations>
            <foldingConfiguration workingWidth="6">
                <foldingParts startMoveDirection="1" turnOnFoldMaxLimit="0.1">
                    <foldingPart speedScale="1" componentJointIndex="1" anchorActor="0" animationName="repliageGauche"/>
                    <foldingPart speedScale="1" componentJointIndex="2" anchorActor="0" animationName="repliageDroite"/>
                </foldingParts>
            </foldingConfiguration>
        </foldingConfigurations>
    </foldable>

    <powerTakeOffs>
        <input inputNode="ptoInput" inputAttacherJointNodes="attacherJoint" aboveAttacher="true"/>
    </powerTakeOffs>

    <powerConsumer forceNode="herse_main_component1" maxForce="35" neededMaxPtoPower="110" ptoRpm="1000"/>

    <turnOnVehicle turnOffIfNotAllowed="true">
        <animationNodes>
{rotors()}
        </animationNodes>
        <sounds>
            <work template="forageWagon01" linkNode="herse_main_component1" volumeScale="0.7" pitchScale="0.8" fadeIn="0.5" fadeOut="1"/>
        </sounds>
    </turnOnVehicle>

    <groundReferenceNodes>
        <groundReferenceNode node="solRefGauche" threshold="0.12"/>
        <groundReferenceNode node="solRefDroite" threshold="0.12"/>
    </groundReferenceNodes>

    <workAreas>
{zones}
    </workAreas>

    <cultivator isPowerHarrow="true" useDeepMode="true">
        <directionNode node="herse_main_component1"/>
        <onlyActiveWhenLowered value="true"/>
        <sounds>
            <work template="crushingStubbles" linkNode="herse_main_component1"/>
        </sounds>
    </cultivator>

    <ai>
        <areaMarkers leftNode="aiMarkerLeft" rightNode="aiMarkerRight" backNode="aiMarkerBack"/>
        <collisionTrigger width="6.1" height="2.5"/>
        <needsLowering value="true"/>
        <allowTurnBackward value="true"/>
    </ai>

    <wearable wearDuration="480" workMultiplier="5" fieldMultiplier="2"/>

@MAP@
</vehicle>
'''


TEXTES = {
    "herse_nom": ("Rotary harrow 6 m", "Kreiselegge 6 m", "Herse rotative 6 m"),
    "herse_type": ("Folding rotary harrow", "Klappbare Kreiselegge", "Herse rotative repliable"),
    "herse_fonction": ("Prepares the seedbed. Needs a PTO. With the rear three-point lift, a seeder can be attached behind it.",
                       "Bereitet das Saatbett vor. Zapfwelle erforderlich. Mit dem Dreipunkt-Heckkraftheber kann eine Drillmaschine angebaut werden.",
                       "Prépare le lit de semence. Prise de force obligatoire. Avec le relevage arrière 3 points, on peut accrocher un semoir derrière."),
    "herse_option": ("Rear three-point lift", "Dreipunkt-Heckkraftheber", "Relevage arrière 3 points"),
    "herse_sans": ("Without", "Ohne", "Sans"),
    "herse_avec": ("With", "Mit", "Avec"),
}
SPECS = ["baseMaterial", "vehicleSettings", "animatedVehicle", "cylindered", "washable", "wearable", "wheels", "attachable", "attacherJoints",
         "powerTakeOffs", "powerConsumer", "turnOnVehicle", "foldable", "groundReference", "workArea", "cultivator", "aiImplement"]


def moddesc():
    sp = "\n".join(f'            <specialization name="{s}"/>' for s in SPECS)
    tx = "\n".join(f'        <text name="{k}">\n            <en>{a}</en>\n            <de>{b}</de>\n            <fr>{c}</fr>\n        </text>' for k, (a, b, c) in TEXTES.items())
    return f'''<?xml version="1.0" encoding="utf-8" standalone="no"?>
<modDesc descVersion="93">
    <author>Mod maison</author>
    <version>1.0.0.0</version>
    <title>
        <en>Rotary harrow 6 m with rear lift</en>
        <de>Kreiselegge 6 m mit Heckkraftheber</de>
        <fr>Herse rotative 6 m avec relevage arrière</fr>
    </title>
    <description>
        <en><![CDATA[Folding 6 m rotary harrow, PTO driven, about 3 m wide on the road. Optional rear three-point lift for a seeder. Unofficial mod.]]></en>
        <de><![CDATA[Klappbare Kreiselegge, 6 m, Zapfwellenantrieb, etwa 3 m Transportbreite. Optionaler Dreipunkt-Heckkraftheber. Inoffizieller Mod.]]></de>
        <fr><![CDATA[Herse rotative repliable de 6 m, entraînée par la prise de force, environ 3 m de large sur la route. Relevage arrière 3 points en option pour un semoir. Mod non officiel.]]></fr>
    </description>
    <iconFilename>icon_herseRotative6m.dds</iconFilename>
    <multiplayer supported="true"/>

    <vehicleTypes>
        <type name="herseRotativeRelevage" className="Vehicle" filename="$dataS/scripts/vehicles/Vehicle.lua">
{sp}
        </type>
    </vehicleTypes>

    <storeItems>
        <storeItem xmlFilename="herseRotative6m.xml"/>
    </storeItems>

    <l10n>
{tx}
    </l10n>
</modDesc>
'''


def main():
    mapping, stats = modele.ecrire(os.path.join(MOD, "herseRotative6m.i3d"))
    x = vehicule()
    ids = [k for k in mapping if re.search(rf'="{k}"', x)]
    m = "    <i3dMappings>\n" + "\n".join(f'        <i3dMapping id="{k}" node="{mapping[k]}"/>' for k in ids) + "\n    </i3dMappings>"
    for nom, t in (("herseRotative6m.xml", x.replace("@MAP@", m)), ("modDesc.xml", moddesc())):
        with open(os.path.join(MOD, nom), "w", encoding="utf-8") as fh:
            fh.write(t)
    if os.path.exists(ZIP):
        os.remove(ZIP)
    with zipfile.ZipFile(ZIP, "w", zipfile.ZIP_DEFLATED) as z:
        for d, _, fs in sorted(os.walk(MOD)):
            for f in sorted(fs):
                p = os.path.join(d, f)
                z.write(p, os.path.relpath(p, MOD).replace(os.sep, "/"))
    print(f"{stats[0]} sommets, {stats[1]} triangles (formes uniques), zip : {os.path.getsize(ZIP) // 1024} Ko")


if __name__ == "__main__":
    main()
