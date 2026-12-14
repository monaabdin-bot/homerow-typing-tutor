/**
 * Curated, age-appropriate English vocabulary for generated drills.
 * Lower-case only; generators capitalise or punctuate only when those
 * characters have been introduced. Teachers can extend this list.
 */
export const EVERYDAY_WORDS = `
a ad add age ago aid aim air all also am an and any are arm art as ask at away
baby back bad bag bake ball band bank base bat be beach bear bed bee best big bike bird bit black blue boat body book box boy brave bread break bring brother brown build bus busy but buy by
cake call calm came camp can car card care cat chair chalk change cheese chess child city class clean clear clock close cloud club coat cold come cook cool corn cost could cup cut
dad dark day dear desk did dig dish do dog done door down draw dream dress drink drive dry duck
each ear early earth easy eat egg end even ever every eye
face fact fair fall far farm fast fat fear feel few field fig fill find fine fire first fish fit five fix flag flat fly fog food foot for form fox free fresh friend frog from front fruit full fun
game garden gas gate gave get gift girl give glad glass go goal gold good got grass great green grew group grow guess guide
had hair half hall hand happy hard has hat have he head hear heat help her here hide high hill him his hit hold home hope horse hot house how huge hurry
ice idea if ill in into is it its
jam jar job join joke jug juice jump just
keep key kid kind king kite knee know
lab lady lake lamp land large last late laugh law lead leaf learn left leg less let letter life lift light like line lion list little live load long look lost lot loud love low lunch
mad made main make man many map mark mask mat may me meal mean meet milk mind miss mix moon more most move much music must my
name near neat neck need nest net new next nice night nine no noon north not note now
oak ocean of off often oil old on once one only open or other our out over own
pack page paint pair pan paper park part pass past path pay pen pencil people pet phone pick picnic pie pig pink place plan plant play please plum point pool poor post pot price prize pull pupil push put
queen quick quiet quite quiz
race rain read ready real red rest rice rich ride right ring rise river road rock roof room root rope rose round row rule run
sad safe said sail salt same sand save saw say school sea seat see seed sell send set shape share sheep shell ship shoe shop short show shy side sign silk sing sister sit six size skill sky sleep slow small smile snow so soap sock soft some song soon sort sound soup south space speak speed spell spend spin sport spring star start stay step stick still stone stop story street strong study such sugar sum sun sure swim
table tail take talk tall tap task taste tea team tell ten tent test than thank that the their them then there they thing think this three tidy tie time tiny to today told too took top town toy track trade train tree trip true try turn two
under unit up us use
van very view visit voice vote
wait walk wall want warm was wash watch water wave way we wear week well went were west wet what wheel when where which white who why wide wild will win wind window wise wish with wood word work world write
yard year yes yet you young your
zero zip zone zoo
`.trim().split(/\s+/);

export const ACADEMIC_WORDS = `
analyse answer argue area atom average balance biology budget calculate cell chart chemistry citizen climate compare conclude connect culture data decimal define design diagram digital energy equal equation estimate evaluate evidence example experiment explain factor force fraction function geography graph history hypothesis identify improve inquiry investigate journal justify language layout library literature market measure method model network number observe organise paragraph percent pattern physics planet polygon population predict process product program project prototype quote ratio reason research result review science sentence society solution solve source specify statement structure summary survey symbol system technology theory triangle variable volume
`.trim().split(/\s+/);

export const ALL_WORDS = [...new Set([...EVERYDAY_WORDS, ...ACADEMIC_WORDS])];
