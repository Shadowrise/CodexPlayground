"""Author the remaining Myakish actions on the movement rig."""
import bpy
import json
import math
from mathutils import Euler, Vector

scene = bpy.data.scenes['Myakish - model']
rig = bpy.data.objects['Myakish Rig']
mesh = bpy.data.objects['Myakish Mesh']
animation = rig.animation_data
FPS = 30
SIDES = (('Left',1),('Right',-1))
ZERO = (0,0,0)
UNIT = (1,1,1)
EASE = lambda t: t*t*(3-2*t)
assert scene.render.fps == FPS and rig.data.bones.get('Right_instep') is not None

# Storyboard shorthand. Convert each pose to continuous face controls before easing.
HAPPY = (1,1,0); BLINK = (.06,1,0); SURPRISE = (1.13,1,1); ANGRY = (.8,1,2)
SAD = (.75,1,3); YAWN = (.44,1,4); DAZED = (1,1,5); SOOTHED = (.56,1,6)

def pose(t, *, move=ZERO, turn=ZERO, shape=UNIT, head=ZERO, arms=None, feet=None, face=HAPPY, cloth=0):
    return dict(t=t, move=move, turn=turn, shape=shape, head=head,
                arms=arms or (ZERO,ZERO), feet=feet or ((0,0,0,0,0),(0,0,0,0,0)),
                face=face, cloth=cloth)

def arm(pitch=0, spread=0, twist=0):
    return (pitch,spread,twist)

def arms(pitch=0, spread=0, twist=0):
    return (arm(pitch,spread,twist),arm(pitch,spread,twist))

def foot(x=0,y=0,z=0,pitch=0,yaw=0):
    return (x,y,z,pitch,yaw)

def feet(x=0,y=0,z=0,pitch=0,yaw=0):
    return (foot(x,y,z,pitch,yaw),foot(x,y,z,pitch,yaw))

def clip(frames, loop, motion, keys, markers, *, mode='ground', status='active', events=None):
    assert len(markers)==3
    return dict(frames=frames,loop=loop,motion=motion,keys=keys,markers=markers,mode=mode,
                status=status,events=events or {})

library = {}

def turn_keys(sign):
    return [
        pose(0, move=(.06*sign,0,-.026), turn=(0,2*sign,0)),
        pose(.22, move=(-.085*sign,.025,-.027), turn=(0,-3*sign,8*sign),
             head=(1,0,11*sign), feet=(foot(.035,.05,.11,-8,8*sign),foot(.022,-.055,0,5,4*sign))),
        pose(.50, move=(.107*sign,0,.026), turn=(0,3*sign,18*sign),
             head=(-1,0,13*sign), arms=(arm(-5,5),arm(5,5)),
             feet=(foot(.078,-.075,0,-5,13*sign),foot(.034,.12,.11,11,6*sign))),
        pose(.76, move=(.045*sign,-.018,-.029), turn=(0,2*sign,9*sign),
             head=(0,0,9*sign), feet=(foot(.05,-.015,0,3,7*sign),foot(.046,.025,0,0,7*sign))),
    ]

def mirrored(keys):
    return [dict(k, arms=k['arms'][::-1], feet=k['feet'][::-1]) for k in keys]

library['RotateLeft'] = clip(24,True,'actorYaw',mirrored(turn_keys(1)),((0,'Turn anticipation'),(.50,'Pivot step'),(.76,'Settle')))
library['RotateRight'] = clip(24,True,'actorYaw',turn_keys(-1),((0,'Turn anticipation'),(.50,'Pivot step'),(.76,'Settle')))
library['Jump'] = clip(21,False,'actorTrajectory',[
    pose(0),pose(.14,move=(0,.06,-.12),shape=(1.08,1.05,.89),arms=arms(16,6),feet=feet(.04,.04)),
    pose(.31,move=(0,-.027,.055),turn=(-6,0,0),shape=(.96,.97,1.11),arms=arms(-13,40),feet=feet(.035,-.03,.095,-19)),
    pose(.52,move=(0,.02,0),turn=(-8,0,0),head=(-6,0,0),arms=arms(-24,43),feet=feet(.062,-.17,.23,-29)),
    pose(.80,move=(0,-.04,-.04),turn=(5,0,0),arms=arms(-6,13),feet=feet(.045,-.025,0,-7)),
    pose(.91,move=(0,0,-.105),shape=(1.07,1.05,.91),arms=arms(15,9),face=(.55,1,0)),pose(1),
], ((.14,'Crouch'),(.52,'Apex tuck'),(.91,'Landing squash')))
library['Fly'] = clip(30,True,'actorTrajectory',[
    pose(0,move=(0,0,.05),turn=(-5,0,0),arms=arms(-15,46),feet=feet(.05,-.13,.14,-27),cloth=8),
    pose(.26,move=(0,-.03,.085),turn=(2,0,0),arms=arms(-23,25),feet=feet(.055,-.09,.12,-13),cloth=2),
    pose(.51,move=(0,-.045,.013),turn=(7,0,0),shape=(1.015,1.015,.973),arms=arms(16,7),feet=feet(.085,.04,.05,12),cloth=-5),
    pose(.77,move=(0,.02,-.025),turn=(-1,0,0),arms=arms(4,26),feet=feet(.05,-.06,.09,-14),cloth=4),
], ((0,'Arms up'),(.51,'Downstroke'),(.77,'Arms recover')))
library['Swim'] = clip(46,True,'actorWaterline',[
    pose(0,move=(0,0,-.08),turn=(10,0,0),head=(-7,0,0),arms=arms(-56,10),
         feet=(foot(.06,.12,.05,7),foot(.04,.02,.17,-20))),
    pose(.26,move=(0,-.025,-.015),turn=(13,2,0),head=(-9,0,0),arms=arms(-29,34),feet=feet(.08,.14,.12,15)),
    pose(.52,move=(0,.028,-.096),turn=(7,0,0),arms=arms(18,33),
         feet=(foot(.04,.02,.18,-20),foot(.06,.12,.05,8))),
    pose(.77,move=(0,.03,-.11),turn=(8,-2,0),arms=arms(-22,12),feet=feet(.07,.12,.09,9)),
], ((0,'Reach'),(.52,'Pull and kick'),(.77,'Recover')))
library['Dash'] = clip(21,False,'actorTrajectory',[
    pose(0,turn=(0,0,0),arms=arms(-9,9)),
    pose(.14,move=(0,.09,-.08),turn=(-8,0,0),shape=(1.06,1.03,.91),arms=arms(25,11),feet=feet(.04,-.08,.085,-13)),
    pose(.42,move=(0,-.14,.04),turn=(38,0,1.5),shape=(.95,1.02,1.06),head=(-16,0,0),
         arms=arms(16,27),feet=feet(.085,.13,.04,21),cloth=25),
    pose(.71,move=(0,-.13,.015),turn=(31,0,-1),head=(-13,0,0),arms=arms(23,23),feet=feet(.07,.16,.03,18),cloth=19),
    pose(.90,move=(0,.012,-.015),turn=(7,0,0),arms=arms(-10,6),feet=feet(.04,.03,.025,7),cloth=-8),pose(1),
], ((.14,'Anticipation'),(.42,'Surge'),(.90,'Brake')),mode='follow')
library['Push'] = clip(19,False,'localPose',[
    pose(0),pose(.19,move=(0,.115,-.04),turn=(-7,0,0),arms=arms(29,10),feet=feet(.035,.02),cloth=-5),
    pose(7/19,move=(0,-.131,-.057),turn=(15,0,0),head=(-7,0,0),shape=(1.06,1.03,.96),
         arms=arms(-71,3,-4),feet=(foot(.05,-.08,0,-5),foot(.05,.085,0,11)),cloth=11),
    pose(.62,move=(0,-.105,-.027),turn=(10,0,0),arms=arms(-57,7),feet=feet(.03,.025)),pose(1),
], ((.19,'Anticipation'),(7/19,'Palms reach'),(.88,'Recoil')),events={'contactSeconds':.23})
library['Roll'] = clip(29,False,'actorKnockback',[
    pose(0),pose(.13,move=(0,0,.05),turn=(-37,0,0),arms=arms(-23,14),feet=feet(.005,-.05,.08,-28),face=SURPRISE),
    pose(.35,move=(0,0,.02),turn=(-143,0,0),shape=(1.04,1.02,.92),arms=arms(-24,3),feet=feet(-.02,-.082,.17,-29),face=BLINK,cloth=-11),
    pose(.49,turn=(-200,0,0),shape=(1.02,1,.95),arms=arms(-19,3),feet=feet(-.02,-.06,.13,-22),face=BLINK,cloth=10),
    pose(.73,turn=(-300,0,0),arms=arms(-8,25),feet=feet(.02,-.04,.07,-10),face=SURPRISE),
    pose(.93,turn=(-359,0,0),move=(0,0,-.067),shape=(1.04,1.02,.94)),pose(1,turn=(-360,0,0)),
], ((.13,'Lose balance'),(.49,'Inverted'),(.93,'Feet recover')),mode='roll')
library['Hello'] = clip(81,False,'localPose',[
    pose(0),pose(.16,move=(.07,.01,-.05),turn=(0,3,0),arms=(arm(4,7),arm(-22,28))),
    pose(.30,move=(.04,0,.165),turn=(-3,3,4),arms=(arm(-6,9),arm(-31,61,17)),feet=(foot(.026,0,.015,-5),foot(.037,-.055,.046,-14)),face=BLINK,cloth=9),
    pose(.46,move=(-.04,0,-.015),turn=(0,-2,2),arms=(arm(-3,6),arm(-22,52,-19))),
    pose(.58,move=(.04,0,.01),turn=(0,2,0),arms=(arm(-2,8),arm(-29,65,21))),
    pose(.72,move=(.012,0,-.01),turn=(0,-1,0),arms=(arm(-4,7),arm(-18,50,-15))),pose(1),
], ((.16,'Hand rises'),(.30,'Wave and hop'),(.58,'Return wave')),mode='hop')
library['Joy'] = clip(72,False,'localPose',[
    pose(0),pose(.18,move=(0,.015,-.115),shape=(1.09,1.06,.88),arms=arms(-12,10)),
    pose(.34,move=(0,-.01,.31),turn=(-5,-6,3),shape=(.98,1,1.045),arms=arms(-27,48),
         feet=(foot(.055,-.07,.04,-21),foot(.05,-.02,.01,-10)),face=BLINK,cloth=12),
    pose(.52,move=(0,.01,-.09),shape=(1.07,1.05,.93),arms=arms(-17,41),face=BLINK,cloth=-8),
    pose(.70,move=(0,0,.191),turn=(-3,5,-2),arms=arms(-21,45),feet=feet(.045,-.05,.025,-12),face=(.06,1.11,0)),
    pose(.86,move=(0,0,-.062),arms=arms(-15,22)),pose(1),
], ((.18,'Crouch'),(.34,'Laughing hop'),(.52,'Soft landing')),mode='hop')
library['Fear'] = clip(72,False,'localPose',[
    pose(0),pose(.14,move=(0,.08,-.053),turn=(-9,0,0),head=(-6,0,0),arms=arms(-28,12),face=SURPRISE),
    pose(.28,move=(0,.195,.20),turn=(-14,0,0),arms=arms(-43,25,-10),feet=feet(.048,-.10,.075,-19),face=SURPRISE,cloth=-12),
    pose(.45,move=(0,.135,-.094),turn=(-3,0,0),shape=(1.065,1.03,.94),arms=arms(-32,14),face=SURPRISE),
    pose(.57,move=(-.04,.10,-.04),turn=(2,-3,0),head=(4,0,0),arms=arms(-37,15),face=SURPRISE),
    pose(.65,move=(.033,.085,-.037),turn=(2,2,0),arms=arms(-36,17),face=SURPRISE),
    pose(.72,move=(-.022,.075,-.035),turn=(2,-1,0),arms=arms(-31,12),face=SURPRISE),pose(1),
], ((.14,'Eyes widen'),(.28,'Startled hop'),(.57,'Shiver')),mode='hop')
library['Anger'] = clip(72,False,'localPose',[
    pose(0),pose(.16,move=(.105,0,-.026),turn=(4,3,0),arms=arms(8,10),face=ANGRY,
         feet=(foot(),foot(.074,-.105,.18,-13))),
    pose(.35,move=(-.136,-.022,-.092),turn=(9,-5,0),shape=(1.08,1.04,.91),arms=arms(15,16),face=ANGRY,feet=feet(.04,-.055)),
    pose(.53,move=(-.103,.015,-.024),turn=(6,-3,0),arms=arms(12,13),face=ANGRY,feet=(foot(.085,-.115,.20,-15),foot())),
    pose(.71,move=(.144,-.028,-.094),turn=(10,5,0),shape=(1.07,1.04,.92),arms=arms(15,17),face=ANGRY,feet=feet(.04,-.05)),
    pose(.88,move=(0,0,-.034),head=(6,0,0),face=ANGRY),pose(1),
], ((.16,'Wind up'),(.35,'Right stomp'),(.71,'Left stomp')))
library['Sad'] = clip(72,False,'localPose',[
    pose(0),pose(.19,move=(0,.023,-.037),head=(8,0,0),arms=arms(3,3),face=SAD),
    pose(.52,move=(0,-.053,-.122),turn=(10,0,0),shape=(1.045,1.03,.92),head=(13,0,0),
         arms=arms(3,0),feet=feet(.008,0,0,3,-8),face=(.46,.92,3)),
    pose(.79,move=(.045,-.03,-.054),turn=(5,1,0),head=(-6,0,-3),arms=arms(-1,4),face=(.77,.94,3)),pose(1),
], ((.19,'Look down'),(.52,'Slump and sigh'),(.79,'Glance up')))

def seat(t, *, move=ZERO, turn=ZERO, head=ZERO, held=arms(-8,8), toes=(0,0), face=HAPPY, cloth=0):
    base=(move[0],move[1]+.085,move[2]-.235)
    return pose(t,move=base,turn=turn,head=head,shape=(1.035,1.02,.943),arms=held,
                feet=(foot(.038,-.32,.081+toes[0],-19),foot(.038,-.32,.081+toes[1],-19)),face=face,cloth=cloth)

library['Sitting'] = clip(96,True,'actorSeat',[
    seat(0),seat(.29,move=(.013,0,.024),turn=(-3,1,0),head=(-3,0,3),toes=(.055,.023),face=SOOTHED),
    seat(.54,move=(0,0,.013),turn=(0,0,0),toes=(.006,.061)),
    seat(.80,move=(-.018,0,-.025),turn=(3,-1,0),head=(1,0,-3),toes=(.027,.019)),
], ((0,'Seated'),(.29,'Relaxed inhale'),(.54,'Foot swing')))
library['Sleep'] = clip(123,True,'authoredBedPosture',[
    pose(0,move=(0,.09,-.09),turn=(-73,0,0),shape=(1.05,1.045,.97),head=(5,0,0),arms=arms(-19,9),feet=feet(.045,-.02,.07,-7),face=(.06,.61,6)),
    pose(.40,move=(0,.09,-.065),turn=(-72,0,0),shape=(1.065,1.07,.988),head=(3,0,0),arms=arms(-16,9),feet=feet(.045,-.02,.069,-6),face=(.06,.68,6),cloth=5),
    pose(.76,move=(0,.09,-.112),turn=(-74,0,0),shape=(1.04,1.037,.96),head=(5,0,0),arms=arms(-20,9),feet=feet(.045,-.02,.063,-8),face=(.06,.58,6)),
], ((0,'Eyes closed'),(.40,'Inhale'),(.76,'Exhale')),mode='recline')
library['Wake'] = clip(60,False,'authoredBedPosture',[
    library['Sleep']['keys'][0],
    pose(.21,move=(0,.082,-.098),turn=(-51,0,0),head=(-8,0,0),arms=arms(-40,16),feet=feet(.045,-.16,.038,-17),face=YAWN),
    pose(.48,move=(0,.068,-.17),turn=(-20,0,0),head=(-9,0,0),arms=arms(-31,58),feet=feet(.105,-.17,.052,-21),face=(.39,1.09,4),cloth=-9),
    pose(.76,move=(0,-.052,-.057),turn=(11,0,0),head=(1,0,0),arms=arms(-26,18),feet=feet(.045,-.05,.015,-5),face=BLINK),pose(1),
], ((0,'Open eyes'),(.48,'Yawn and stretch'),(1,'Stand')),mode='recline')
library['Climb'] = clip(39,True,'actorLadder',[
    pose(0,move=(.065,-.076,.007),turn=(6,3,-4),head=(-17,0,1),arms=(arm(-72,23),arm(-33,12)),
         feet=(foot(.045,-.043,.08,-14),foot(.04,-.09,.25,-22))),
    pose(.25,move=(0,-.08,.061),turn=(7,-1,0),head=(-16,0,0),arms=(arm(-52,17),arm(-64,17)),
         feet=(foot(.046,-.175,.23,-21),foot(.045,-.08,.146,-11))),
    pose(.50,move=(-.066,-.076,.005),turn=(6,-3,4),head=(-17,0,-1),arms=(arm(-33,12),arm(-72,23)),
         feet=(foot(.04,-.09,.25,-22),foot(.045,-.043,.08,-14))),
    pose(.75,move=(0,-.08,.055),turn=(7,1,0),head=(-16,0,0),arms=(arm(-64,17),arm(-52,17)),
         feet=(foot(.045,-.08,.146,-11),foot(.046,-.175,.23,-21))),
], ((0,'Left hand and right foot'),(.25,'Passing rung'),(.50,'Opposite reach')))
library['Lookout'] = clip(111,True,'localPose',[
    pose(0,move=(.061,-.028,-.026),turn=(3,2,-4),head=(-4,2,-24),arms=arms(-23,6)),
    pose(.34,move=(0,-.055,-.016),turn=(4,0,0),head=(-8,0,0),arms=arms(-28,7),face=BLINK),
    pose(.66,move=(-.07,-.024,-.027),turn=(3,-2,5),head=(-5,-2,25),arms=arms(-20,8)),
], ((0,'Look left'),(.34,'A view ahead'),(.66,'Look right')))
library['Swing'] = clip(84,True,'actorSwing',[
    seat(0,move=(0,.005,-.02),turn=(-11,0,0),head=(4,0,0),held=arms(-28,20),toes=(.019,.02),cloth=-6),
    seat(.24,turn=(-2,0,0),head=(-4,0,0),held=arms(-24,16),toes=(.041,.048)),
    seat(.50,move=(0,-.038,.02),turn=(7,0,0),head=(-9,0,0),held=arms(-19,20),toes=(.115,.112),face=(.6,1.04,0),cloth=9),
    seat(.76,move=(0,0,-.01),turn=(-1,0,0),head=(-3,0,0),held=arms(-23,17),toes=(.054,.049)),
], ((0,'Rear extreme'),(.24,'Low point'),(.50,'Forward extreme')),mode='follow')
library['LeafDive'] = clip(81,False,'actorTrajectory',[
    pose(0),pose(.13,move=(0,.057,-.073),turn=(-7,0,0),arms=arms(17,11),shape=(1.061,1.04,.94)),
    pose(.27,move=(0,-.063,.044),turn=(11,0,0),head=(-8,0,0),arms=arms(-15,34),feet=feet(.062,-.03,.08,-11)),
    pose(.49,move=(0,-.072,.048),turn=(22,0,-2),head=(-13,0,0),arms=arms(-13,40),feet=feet(.083,.067,.088,12),cloth=17),
    pose(.72,move=(0,-.037,-.036),turn=(10,0,0),arms=arms(-11,21),feet=feet(.075,-.09,.036,-15)),
    pose(.85,move=(0,0,-.16),turn=(6,0,0),shape=(1.12,1.08,.856),arms=arms(-14,28),face=BLINK,cloth=-12),pose(1),
], ((.13,'Push off'),(.49,'Over leaves'),(.85,'Soft impact')),mode='follow')
library['Cart'] = clip(72,True,'actorCart',[
    seat(0,held=arms(-30,9),toes=(.33,.33)),seat(.28,move=(0,-.083,-.033),turn=(12,3,0),head=(-6,0,0),held=arms(-31,12),toes=(.46,.46),cloth=10),
    seat(.56,move=(0,.058,.031),turn=(-8,-2,0),head=(5,0,0),held=arms(-28,11),toes=(.27,.27),face=(.57,1.07,0),cloth=-8),
    seat(.79,move=(0,.009,-.018),turn=(2,0,0),held=arms(-31,9),toes=(.35,.35)),
], ((0,'Settled in cart'),(.28,'Lean downhill'),(.56,'Rebound')),mode='follow')
library['Boat'] = clip(96,True,'actorBoat',[
    seat(0,held=arms(-21,14)),seat(.25,move=(-.052,0,.021),turn=(1,-5,-1),head=(0,3,-4),held=arms(-25,17)),
    seat(.62,move=(.052,0,.019),turn=(1,5,1),head=(0,-3,4),held=arms(-24,17),face=SOOTHED),
], ((0,'Seat rest'),(.25,'Rock left'),(.62,'Rock right')),mode='follow')
library['Balloon'] = clip(96,True,'actorBalloon',[
    pose(0,move=(0,0,-.021),arms=arms(-19,19)),
    pose(.25,move=(-.067,.01,-.029),turn=(1,-5,-1),head=(-9,3,-7),arms=(arm(-23,24),arm(-18,16)),feet=feet(.043,.008),cloth=-8),
    pose(.68,move=(.069,.004,-.027),turn=(1,5,1),head=(-8,-3,7),arms=(arm(-18,16),arm(-23,24)),feet=feet(.043,.008),cloth=9),
], ((0,'Basket rest'),(.25,'Balance left'),(.68,'Balance right')))
library['FireflyRide'] = clip(72,True,'actorMount',[
    seat(0,move=(0,-.03,.06),turn=(4,0,0),held=arms(-27,14),toes=(.023,.022)),
    seat(.34,move=(0,-.09,.12),turn=(14,3,-3),head=(-7,0,0),held=arms(-36,18),toes=(.055,.033),cloth=13),
    seat(.69,move=(0,-.013,.064),turn=(2,-2,1),head=(1,0,0),held=arms(-24,12),face=SOOTHED,cloth=-5),
], ((0,'Saddle rest'),(.34,'Lift and lean'),(.69,'Level out')),mode='follow')
library['Trampoline'] = clip(36,False,'actorTrajectory',[
    pose(0),pose(.18,move=(0,.036,-.205),turn=(5,0,0),shape=(1.14,1.10,.806),arms=arms(19,14),cloth=-9),
    pose(.36,move=(0,0,.094),turn=(-6,0,0),shape=(.93,.96,1.16),head=(-3,0,0),arms=arms(-29,44),feet=feet(.034,-.04,.12,-16),cloth=14),
    pose(.56,move=(0,0,.027),turn=(-9,0,0),shape=(.96,.98,1.05),arms=arms(-22,32),feet=feet(.043,-.19,.175,-24)),
    pose(.83,move=(0,0,-.13),turn=(6,0,0),shape=(1.09,1.07,.88),arms=arms(-9,18),face=BLINK,cloth=-14),pose(1),
], ((.18,'Press mat'),(.36,'Stretch upward'),(.83,'Landing squash')))
library['Eat'] = clip(45,False,'localPose',[
    pose(0),pose(.09,move=(0,.016,-.025),head=(5,0,-2),arms=arms(-8,8),face=(1,.72,0)),
    pose(.16,move=(0,.024,-.032),head=(8,0,-3),arms=arms(-12,10),face=(1.02,.66,1)),
    pose(.31,move=(0,-.083,-.045),turn=(7,0,0),head=(-5,0,0),shape=(1.035,1.045,.982),arms=arms(-30,14),face=(1.06,1.14,1)),
    pose(.57,move=(0,.005,.022),turn=(-5,0,0),head=(-12,0,0),shape=(1.082,1.064,1.055),arms=arms(-22,8),face=(.48,.57,1)),
    pose(.73,move=(0,.02,-.036),turn=(4,0,0),head=(2,0,0),shape=(1.034,1.024,.97),arms=arms(-14,9),face=(.14,.68,0)),
    pose(.87,face=(.34,.9,6)),pose(1),
], ((.31,'Inhale fruit'),(.57,'Swallow'),(.73,'Satisfied blink')),events={'pullSeconds':.18,'biteSeconds':.95})
library['Attack'] = clip(27,False,'localPose',[
    pose(0),pose(.25,move=(.085,.11,-.055),turn=(-8,4,11),head=(3,0,1),arms=(arm(-5,16),arm(32,26)),face=ANGRY),
    pose(.48,move=(-.07,-.121,-.059),turn=(14,-4,-16),head=(-7,0,4),arms=(arm(17,18),arm(-77,12)),face=(.75,1,2),cloth=13),
    pose(.70,move=(-.04,-.038,-.025),turn=(8,-2,-6),arms=(arm(8,11),arm(-37,10))),pose(1),
], ((.25,'One-arm windup'),(.48,'Contact'),(.88,'Return')),status='archive')
library['Death'] = clip(43,False,'localFall',[
    pose(0),pose(.21,move=(0,.1,.036),turn=(-27,0,0),arms=arms(-18,37),feet=feet(.048,-.13,.069,-17),face=SURPRISE),
    pose(.52,move=(0,.09,.015),turn=(-93,0,0),shape=(1.055,1.045,.928),arms=arms(-12,22),feet=feet(.055,-.073,.04,-16),face=BLINK),
    pose(.72,move=(0,.088,-.03),turn=(-82,0,0),arms=arms(-4,14),feet=feet(.067,-.062,.035,-11),face=(.06,.69,6)),
    pose(1,move=(0,.082,-.028),turn=(-89,0,0),arms=arms(-3,12),feet=feet(.062,-.063,.028,-10),face=(.06,.65,6)),
], ((.21,'Trip'),(.52,'Back impact'),(1,'Rest')),mode='fall',status='archive')
library['CarryBread'] = clip(36,True,'overlayUpperBody',[
    pose(0,arms=(arm(-9,6),arm(-53,9,-14)),head=(-4,0,-3),face=(1,.92,0)),
    pose(.26,arms=(arm(4,6),arm(-55,9,-12)),head=(-3,0,-3),face=(1,.92,0)),
    pose(.50,arms=(arm(12,7),arm(-52,10,-16)),head=(-4,0,-2),face=(1,.92,0)),
    pose(.74,arms=(arm(3,6),arm(-55,9,-12)),head=(-3,0,-3),face=(1,.92,0)),
], ((0,'Hold bread'),(.26,'First carry step'),(.50,'Opposite carry step')),status='overlay')
library['DuelDazed'] = clip(72,True,'localPose',[
    seat(0,held=arms(-13,12),face=DAZED),seat(.25,move=(-.10,.017,-.024),turn=(4,-9,3),head=(4,-6,0),held=arms(-11,14),face=DAZED,cloth=-7),
    seat(.67,move=(.10,.012,-.022),turn=(4,9,-3),head=(4,6,0),held=arms(-11,15),face=DAZED,cloth=7),
], ((0,'Dazed seated'),(.25,'Tilt left'),(.67,'Tilt right')),status='overlay')

# Fold the little boots over the seat boards and above the firefly's wings.
for name,lift in (('Sitting',.175),('Swing',.34),('FireflyRide',.285)):
    for key in library[name]['keys']:
        key['feet']=tuple((x,y,z+lift,pitch,yaw) for x,y,z,pitch,yaw in key['feet'])

def blend(a,b,t):
    if isinstance(a,tuple):
        return tuple(blend(x,y,t) for x,y in zip(a,b))
    return a+(b-a)*t

def face_controls(pose):
    eye,size,style=pose
    width,height,curve,lift,tilt,daze=(
        (.124,.026,.046,0,0,0),       # Smile
        (.079,.097,.003,.022,0,0),    # Inhale / surprise
        (.105,.029,-.026,-.016,.26,0),
        (.108,.023,-.038,-.012,-.24,0),
        (.110,.123,.002,.023,-.05,0), # Yawn
        (.063,.080,.005,.018,0,1),    # Dazed
        (.106,.018,.036,.004,0,0),    # Relaxed
    )[style]
    return eye,(width*size/.124,height*size/.026,1+(curve*size-.046)*8),(1+lift*10,1+tilt*2,1+daze)

def sample(keys,t):
    for a,b in zip(keys,keys[1:]):
        if t <= b['t']+1e-8:
            u = max(0,min(1,(t-a['t'])/(b['t']-a['t'])))
            state={key:blend(a[key],b[key],EASE(u)) for key in a if key!='t'}
            state['face']=blend(face_controls(a['face']),face_controls(b['face']),EASE(u))
            return state
    raise ValueError(f'No pose at {t}')

def xyzmul(a,b):
    return Vector(tuple(x*y for x,y in zip(a,b)))

def rotation(angles):
    return Euler(tuple(math.radians(a) for a in angles)).to_quaternion()

previous_rotations = {}
def key_transform(name,offset,turn,scale,frame,group):
    bone = rig.pose.bones[name]
    basis = bone.bone.matrix_local.to_3x3()
    orientation = basis.to_quaternion()
    q = orientation.inverted() @ turn @ orientation
    last = previous_rotations.get(name)
    if last:
        q.make_compatible(last)
    previous_rotations[name] = q.copy()
    bone.rotation_mode='QUATERNION'
    bone.location=basis.inverted() @ Vector(offset)
    bone.rotation_quaternion=q
    bone.scale=tuple(sum(basis[row][col]**2*scale[row] for row in range(3)) for col in range(3))
    for channel in ('location','rotation_quaternion','scale'):
        bone.keyframe_insert(channel,frame=frame,group=group)

def prepare_attachment_bones():
    definitions = (
        ('Myakish_face','Root',(0,0,.69),(0,0,.89)),
        ('Myakish_brows','Root',(.06,0,.69),(.06,0,.89)),
        ('Right_hand_attachment','Right_shoulder',(-.968,-.420,1.342),(-.968,-.54,1.342)),
        ('Left_hand_attachment','Left_shoulder',(.968,-.420,1.342),(.968,-.54,1.342)),
        ('Myakish_mouth','Head',(0,-.702,1.82),(0,-.83,1.82)),
        ('Myakish_seat','Body_motion',(0,.07,.45),(0,.07,.65)),
        ('Left_arm_anchor','Left_shoulder',(.78,-.275,1.38),(.78,-.275,1.57)),
        ('Right_arm_anchor','Right_shoulder',(-.78,-.275,1.38),(-.78,-.275,1.57)),
    )
    missing=[spec for spec in definitions if not rig.data.bones.get(spec[0])]
    if not missing:
        return
    view=bpy.context.view_layer
    active=view.objects.active
    selected=list(bpy.context.selected_objects)
    for obj in selected:obj.select_set(False)
    rig.select_set(True);view.objects.active=rig
    try:
        bpy.ops.object.mode_set(mode='EDIT')
        for name,parent,head,tail in missing:
            bone=rig.data.edit_bones.new(name);bone.head=head;bone.tail=tail
            bone.parent=rig.data.edit_bones[parent];bone.use_deform=name.endswith('_arm_anchor')
    finally:
        if rig.mode=='EDIT':bpy.ops.object.mode_set(mode='OBJECT')
        rig.select_set(False)
        for obj in selected:obj.select_set(True)
        view.objects.active=active
    for side,sign in SIDES:
        name=side+'_arm_anchor'
        if mesh.vertex_groups.get(name):continue
        group=mesh.vertex_groups.new(name=name)
        upper=mesh.vertex_groups[side+'_shoulder']
        label=mesh.vertex_groups['Part | '+side+' soft mitten'].index
        for vertex in mesh.data.vertices:
            if not any(item.group==label for item in vertex.groups):continue
            weight=EASE(max(0,min(1,(.935-sign*vertex.co.x)/.16)))
            if weight:
                group.add([vertex.index],weight,'REPLACE')
                upper.add([vertex.index],1-weight,'REPLACE')

prepare_attachment_bones()
body_pivot=rig.pose.bones['Body_motion'].bone.head_local.copy()
feet_data={}
for side,sign in SIDES:
    name=side+'_foot_pivot'
    center=rig.pose.bones[name].bone.head_local.copy()
    membership=mesh.vertex_groups[name].index
    shell=[v.co-center for v in mesh.data.vertices if v.co.z<.24 and any(g.group==membership and g.weight>.999 for g in v.groups)]
    feet_data[side]=(center,shell)

body_group=mesh.vertex_groups['Part | Body - continuous two-lobed bread spirit'].index
body_shell=[v.co.copy() for i,v in enumerate(mesh.data.vertices)
            if i%4==0 and any(g.group==body_group and g.weight>.99 for g in v.groups)]

def build_frame(p, frame, mode):
    offset=Vector(p['move']); turn=rotation(p['turn']); shape=p['shape']
    follow=mode in ('follow','roll','recline','fall')
    if follow:
        center=Vector((0,.015,1.235))-body_pivot
        offset+=center-turn @ xyzmul(center,shape)
    if mode in ('roll','recline','fall'):
        # The local pose pivots over the body rather than spinning through the floor.
        low=min((body_pivot+offset + turn @ xyzmul(v-body_pivot,shape)).z for v in body_shell)
        offset.z-=min(0,low)
        if mode=='fall':
            landing=EASE(max(0,min(1,(abs(p['turn'][0])-12)/65)))
            offset.z-=landing*max(0,low)
    key_transform('Body_motion',offset,turn,shape,frame,'Body | weight and pose')
    key_transform('Head',ZERO,rotation(p['head']),UNIT,frame,'Head | follow through')

    for i,(side,sign) in enumerate(SIDES):
        pitch,spread,twist=p['arms'][i]
        raise_arm=max(0,abs(spread)-34)
        reach=max(0,-pitch-22)
        out=.0037*raise_arm+.0036*reach
        forward_compensation=-max(0,-pitch-45)*.0008
        shoulder_offset=Vector((sign*out,forward_compensation,-.0012*reach-.0007*raise_arm))
        arm_rotation=rotation((pitch,-sign*spread,sign*twist))
        key_transform(side+'_shoulder',shoulder_offset,arm_rotation,UNIT,frame,'Arms | gesture')
        # A soft inner attachment stays in the belly as the outside of the mitten swings.
        pivot=rig.pose.bones[side+'_shoulder'].bone.head_local
        arm_anchor=rig.pose.bones[side+'_arm_anchor'].bone.head_local
        moved=pivot+shoulder_offset+arm_rotation@(arm_anchor-pivot)
        anchor_shift=arm_rotation.inverted()@(arm_anchor-moved)
        key_transform(side+'_arm_anchor',anchor_shift,rotation(ZERO),UNIT,frame,'Arms | skin attachment')
        dx,dy,lift,pitch,yaw=p['feet'][i]
        center,shell=feet_data[side]
        foot_rotation=rotation((pitch,0,yaw))
        foot_scale=(1+.012*max(0,1-lift*8),1,.985)
        transform=Vector((sign*dx,dy,lift))
        if follow:
            target=body_pivot+offset+turn @ xyzmul(center+transform-body_pivot,shape)
            transform=target-center
            foot_rotation=turn @ foot_rotation
            if mode in ('roll','recline','fall'):
                sole=min((center+transform+foot_rotation @ xyzmul(v,foot_scale)).z for v in shell)
                transform.z-=min(0,sole)
        else:
            low=min((foot_rotation @ xyzmul(v,foot_scale)).z for v in shell)
            transform.z=lift-center.z-low
            if mode=='hop':
                transform.z+=max(0,offset.z)
        key_transform(side+'_foot_pivot',transform,foot_rotation,foot_scale,frame,'Feet | contact and tuck')
        anchor=Vector((.225*sign,-.066,.406))-body_pivot
        target=body_pivot+offset+turn @ xyzmul(anchor,shape)
        foot_top=center+transform+foot_rotation @ Vector((0,0,.198*foot_scale[2]))
        shift=target-foot_top
        if follow:
            # Follow the upper foot in the body frame so reclining has the same cushion shape.
            local=turn.inverted() @ shift
            local.z=max(-.045,min(.24,local.z))
            shift=turn @ local
        else:
            shift.z=max(-.042,min(.27,shift.z))
        if shift.length>.55:shift.length=.55
        rest=foot_rotation.inverted() @ shift
        rest=tuple(component/axis for component,axis in zip(rest,foot_scale))
        key_transform(side+'_instep',rest,rotation(ZERO),UNIT,frame,'Feet | instep')

        base_flutter=p['cloth']
        trailing=base_flutter*(.91 if i else 1)
        key_transform('Scarf_tip_'+side,ZERO,rotation((trailing,1.5*sign+.13*base_flutter,.18*sign*trailing)),
                      UNIT,frame,'Scarf | cotton tips')
        eyelid=rig.pose.bones[side+'_eyelid_pivot']
        eyelid.scale=(1,p['face'][0],1)
        eyelid.keyframe_insert('scale',frame=frame,group='Face | expression')
    key_transform('Scarf',ZERO,rotation((p['cloth']*.04,0,0)),UNIT,frame,'Scarf | collar')
    write_face(p['face'][1],p['face'][2],frame)

def write_face(mouth,brows,frame):
    for name,value in (('Myakish_face',mouth),('Myakish_brows',brows)):
        bone=rig.pose.bones[name]
        bone.scale=value
        bone.keyframe_insert('scale',frame=frame,group='Face | expression')

def fcurves(action,slot):
    return action.layers[0].strips[0].channelbag(slot).fcurves

def copy_walk_support(action,slot):
    walk=bpy.data.actions['Walk']
    source=next(bag for bag in walk.layers[0].strips[0].channelbags)
    dest=fcurves(action,slot)
    for curve in list(dest):
        if any(part in curve.data_path for part in ('Body_motion','_foot_pivot','_instep')):
            dest.remove(curve)
    for curve in source.fcurves:
        if not any(part in curve.data_path for part in ('Body_motion','_foot_pivot','_instep')):
            continue
        new=dest.new(curve.data_path,index=curve.array_index,group_name='Feet | gait under carry')
        for key in curve.keyframe_points:
            k=new.keyframe_points.insert(key.co.x,key.co.y,options={'FAST'})
            k.interpolation=key.interpolation
            k.handle_left_type=k.handle_right_type='FREE'
            k.handle_left, k.handle_right=key.handle_left,key.handle_right
        new.update()

def build_action(name, spec):
    previous_rotations.clear()
    old=bpy.data.actions.get(name)
    if old:
        assert old.get('myakish_full_library')
        bpy.data.actions.remove(old)
    current=bpy.data.actions.new(name)
    animation.action=current
    frames=spec['frames']; keys=spec['keys']
    if spec['loop']:
        keys=keys+[dict(keys[0],t=1)]
    for tick in range(2*frames+1):
        frame=1+tick/2
        build_frame(sample(keys,tick/(2*frames)),frame,spec['mode'])
        if name.startswith('Rotate') and tick in (0,2*frames):
            rig.rotation_mode='QUATERNION';rig.rotation_quaternion=(1,0,0,0)
            rig.keyframe_insert('rotation_quaternion',frame=frame,group='Game | actor orientation')
    for curve in fcurves(current,animation.action_slot):
        for key in curve.keyframe_points:
            key.interpolation='LINEAR'
        curve.update()
    if name=='CarryBread':
        copy_walk_support(current,animation.action_slot)
    current.use_fake_user=True
    current.asset_mark()
    current.asset_data.description=f"{name} · {spec['motion']} · {spec['status']}"
    current['myakish_full_library']=True
    current['myakish_loop']=spec['loop']
    current['game_motion']=spec['motion']
    current['game_status']=spec['status']
    current['playback_end']=frames if spec['loop'] else frames+1
    current['pose_frames']=[1+round(p*frames) for p,_ in spec['markers']]
    for frame, (_,label) in zip(current['pose_frames'],spec['markers']):
        current.pose_markers.new(label).frame=frame
    return current

idle=bpy.data.actions['Idle']
animation.action=idle
for name in globals().get('LIBRARY_ONLY',library):
    build_action(name,library[name])
    animation.action=idle
# Preserve the faces authored earlier with a complete default channel in every Action.
for name in ('Idle','Walk','Run','WalkBackward'):
    action=bpy.data.actions[name];animation.action=action
    action['myakish_loop']=True;action['game_motion']='localPose' if name=='Idle' else 'speedMatchedInPlace'
    action['game_status']='active'
    for frame in action.frame_range:
        for side,_ in SIDES:
            key_transform(side+'_arm_anchor',ZERO,rotation(ZERO),UNIT,frame,'Arms | skin attachment rest')
    smile_curve=fcurves(action,animation.action_slot).find('["Idle smile size"]',index=0)
    if smile_curve:
        for key in smile_curve.keyframe_points:
            _,mouth,brows=face_controls((1,key.co.y,0))
            write_face(mouth,brows,key.co.x)
    else:
        for frame in action.frame_range:
            _,mouth,brows=face_controls(HAPPY)
            write_face(mouth,brows,frame)

animation.action=idle
scene.frame_start=1;scene.frame_end=72;scene.use_preview_range=False;scene.frame_set(1)
scene['myakish_stage']='34 actions for future Kirby integration'
if globals().get('LIBRARY_MANIFEST'):
    catalogue={}
    for name in ('Idle','Walk','Run','WalkBackward',*library):
        action=bpy.data.actions[name]
        entry={
            'loop':bool(action['myakish_loop']),'status':action['game_status'],
            'motion':action['game_motion'],'duration':round((action.frame_range[1]-1)/FPS,7),
            'poseFrames':list(action.get('pose_frames',(1,37,60))),
            'playbackEnd':action['playback_end'],
        }
        if name in library and library[name]['events']:entry['events']=library[name]['events']
        if 'stride_distance' in action:entry['strideDistance']=action['stride_distance']
        if name=='CarryBread':entry['overlayBoneNames']=['Right_shoulder','Right_arm_anchor']
        catalogue[name]=entry
    with open(LIBRARY_MANIFEST,'w',encoding='utf-8',newline='\r\n') as handle:
        json.dump({'fps':FPS,'forward':'+Z in glTF, -Y in Blender','clips':catalogue},handle,ensure_ascii=False,indent=2)
        handle.write('\n')
print(f'Myakish: {len(library)+4} actions, {len(rig.data.bones)} bones')
