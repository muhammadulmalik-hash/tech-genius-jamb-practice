/**
 * The Lekki Headmaster — a study retelling of the novel.
 *
 * COPYRIGHT: the novel "The Lekki Headmaster" by Kabir Alabi Garba
 * is copyrighted. This file does NOT reproduce the book's text and
 * does not copy passages from any study guide. It is an original
 * retelling written fresh in our own words, from the facts in the
 * published study guides, so a student can revise the story before
 * answering the 100 practice questions in
 * data/questions/lekki-headmaster.json. The page says so plainly,
 * and students should read their own copy of the novel for the
 * full story — the novel itself is the final authority, and any
 * detail here should be checked against it.
 *
 * Every fact in the retelling is one the study guides establish.
 * Where the guides disagree (Chapter 1: one guide describes a
 * 4:30 p.m. office scene, the others a morning assembly), the
 * retelling follows the morning assembly and asserts no time of
 * day — the same choice the question bank makes.
 */

export interface StoryChapter {
  number: number;
  title: string;
  paragraphs: string[];
}

export interface StoryPerson {
  name: string;
  role: string;
  detail: string;
}

export interface StoryTheme {
  title: string;
  text: string;
}

export const LEKKI_STORY_NOTICE =
  "This is a study retelling of the novel, written in our own words to help you revise. " +
  "It is not the text of the book. For the full story, read your own copy of " +
  "The Lekki Headmaster by Kabir Alabi Garba — the novel itself is the final authority.";

export const LEKKI_STORY = {
  title: "The Lekki Headmaster",
  author: "Kabir Alabi Garba",
  intro: [
    "The Lekki Headmaster, written by Kabir Alabi Garba, is the official reading text for the JAMB Use of English paper. The novel has 12 chapters, running from \u201cDusk\u201d to \u201cDawn\u201d.",
    "It follows Mr. Bepo Adewale, the principal of Stardom Schools in Lekki, Lagos, where he has worked for 24 years. His wife Seri, a nurse, and their children Nike and Kike already live in the United Kingdom, and Bepo must decide whether to join them or stay with his students and his school.",
  ],
  chapters: [
    {
      number: 1,
      title: "Dusk",
      paragraphs: [
        "At morning assembly at Stardom Schools, a private school in Lekki, Lagos, Ikenna Egbu first tells the students about a school trip to Jos. Then Angel, the chapel prefect, hands the microphone to Principal Adebepo Adewale \u2014 Bepo. He tries to speak, but breaks down weeping, cannot say what he planned to announce \u2014 his departure \u2014 and drops the microphone.",
        "The school had just celebrated strong WASSCE results, and its boarding fees had been restructured \u2014 lowered from \u20a6250,000 to \u20a6165,000 \u2014 so that more than 80 percent of parents moved their children into the boarding house and morning punctuality improved. With the school doing well, nobody understands Bepo\u2019s tears.",
        "Vice Principal Mrs. Grace Apeh brings the assembly to an end and alerts the Managing Director, Mrs. Ibidun Gloss. Mrs. Gloss questions Bepo, and Mr. Wande \u2014 a physics teacher who is also a pastor \u2014 suggests calling Bepo\u2019s wife in the United Kingdom. Bepo says little, so Mrs. Gloss sends him home to rest.",
      ],
    },
    {
      number: 2,
      title: "The Enticement",
      paragraphs: [
        "Five days after the assembly, Bepo explains his plan: he has accepted a teaching job in the United Kingdom and will join his wife Seri and their children Nike and Kike. The long separation has strained his marriage, and Seri has been urging him to come.",
        "His colleagues weigh the money. The UK job pays about \u00a33,600 a month, against about \u20a6400,000 a month at Stardom. Mrs. Ignatius, a parent at the school, offered to help Bepo with the visa process and painted an enticing picture of life in England. Seri herself shares stories of Nigerians abroad \u2014 including a former school principal now working as a care home assistant \u2014 to prepare him for life there.",
        "Bepo confides in three close colleagues: Mr. Audu, the Fine Arts teacher and resident comedian; Mr. Oyelana, the CRK teacher; and Mrs. Apeh, the Vice Principal.",
        "The chapter also explains his nickname. When Bepo headed Stardom Kiddies, Mr. Audu compared the way he settled staff quarrels to King Oloja\u2019s handling of disputes in the television drama Village Headmaster, and \u201cThe Lekki Headmaster\u201d stuck. Bepo served as Headmaster at Stardom Kiddies for four years before becoming principal. He had hoped to retire at fifty-five, and had thought of starting another school or going into transport. What weighs on him most is leaving the school where he created the Invention Club and started the excursion programme.",
      ],
    },
    {
      number: 3,
      title: "Migration Tales",
      paragraphs: [
        "Seri keeps sharing stories of Nigerians in the UK, to prepare Bepo for the reality of life abroad. \u201cJapa\u201d is Yoruba slang meaning \u201cto run\u201d or \u201cto flee\u201d, and the chapter shows how differently the same journey can end.",
        "Sola, a former Stardom teacher, and her husband borrowed money to move to Manchester. The move brought expenses and job changes \u2014 she changed jobs three times in six months \u2014 but she values the free schooling and healthcare her children receive. Riike did well in the United States and bought two houses in Ibadan. Akindele spent twenty years in America and returned to Nigeria penniless after a divorce stripped him of his assets. Others struggle in smaller ways: university lecturers driving Uber, architects cleaning offices at night.",
        "Jare left a banking job in Nigeria and now cares for an elderly couple in London, distressed by the demanding work. Hope went to Britain for a master\u2019s degree, but the arrangement fell apart when his wife stopped supporting him.",
        "Bepo thinks about who he is at Stardom. The students call him \u201cPrincipoo\u201d. He greets students at the school gate every Monday and Wednesday, puts his left hand in his pocket while speaking, and often says \u201cother things being equal...\u201d before making a point. His favourite warning to students is, \u201cIf you say education is too expensive, try ignorance!\u201d He fears becoming, in the words of a returned doctor friend, \u201ca nobody trying to become a somebody\u201d. An Idoma neighbour\u2019s proverb stays with him: sugar cane and bitter leaf draw different tastes from the same rain.",
      ],
    },
    {
      number: 4,
      title: "A Case of Visa Denied",
      paragraphs: [
        "Mrs. Ignatius calls Bepo late at night about a family crisis. During the visa process, a DNA test showed that her husband, Mr. Ibe Ignatius, was not the biological father of their fifteen-year-old daughter Favour, a student at Stardom. The visas were denied and the family broke apart. Ibe wants his wife and Favour to leave, and Mrs. Ignatius fears he may walk out.",
        "Bepo knows the visa process himself. His first application to the British High Commission was denied because the immigration officer could not believe a man with a stable career would leave it all behind. He applied again with stronger documentation and was granted the visa.",
        "The late-night call leads Bepo to recall another parent\u2019s trouble. Bibi Ladele, the daughter of Mrs. Mary Ladele, has nightmares about her Government teacher, Mr. Ayesoro, whose prominent facial tribal marks frighten her. The students nickname him \u201cMr. Owala\u201d. Bibi screams so badly that her siblings, Tim and Love, are woken, and neither the children nor their mother sleeps again that night.",
        "Bibi had feared Mr. Ayesoro since meeting him at a Blue House basketball practice, and she had to be moved to Green House. Fearing the Ladele family might withdraw their children from the school, the management transfers Mr. Ayesoro to Stardom Hub, the property wing of the Stardom Group of Companies.",
      ],
    },
    {
      number: 5,
      title: "Snake in the Roof",
      paragraphs: [
        "During long break, Mrs. Gloss takes a walk and discovers a piece of land behind the school where seventeen staff vehicles are secretly parked. The security guard, Jombo, tells her the teachers hide their cars from management.",
        "The Managing Director summons Bepo and the school accountant, Mr. Jeremi Amos, suspecting that staff are stealing from the school. They assure her the finances are intact: many teachers bought their cars with loans from the Stardom Cooperative Society and repay them through salary deductions. The cooperative holds about \u20a695 million, with over \u20a650 million loaned out to staff.",
        "At an emergency board meeting, the chairman, Chief Mrs. Solape Bayo \u2014 the Managing Director\u2019s mother \u2014 says the situation is like hanging a snake in the roof and going to bed. The board caps borrowing at \u20a6250,000 per staff member, requires every loan to be approved by the Managing Director, and demands notice of cooperative elections. Behind the rule is a fear: staff growing financially independent might pool their resources and open a rival school.",
      ],
    },
    {
      number: 6,
      title: "Ade as Well as Jide COMES vs. COME",
      paragraphs: [
        "During an Open Day, Mr. Guta \u2014 a parent with two children at Stardom \u2014 sees the sentence \u201cAde as well as Jide comes early\u201d in his son\u2019s notebook and insists it is wrong. He complains to the Managing Director. Mrs. Gloss, furious, orders Mr. Fafore, the English teacher who wrote the sentence, to be sacked within 30 minutes, and a dismissal letter is issued.",
        "Fafore is a devoted teacher. He earns \u20a6175,000 a month, lives in Ifo in Ogun State in a house he built himself, wakes at 4:00 a.m. every day, and has twice won the Most Punctual Teacher Award.",
        "At an emergency staff meeting the Managing Director reads the sentence aloud, but Bepo calmly explains that \u201cas well as\u201d does not make a plural subject: the verb agrees with \u201cAde\u201d, the main subject, so \u201ccomes\u201d is correct. With \u201cAde and Jide\u201d as a compound subject, the verb would be \u201ccome\u201d. The staff check the rule on their phones and find that Bepo and Fafore are right. Mrs. Gloss reverses the dismissal, and Mr. Audu breaks the awkward silence with a joke \u2014 \u201cMr. Fafore, as well as the principal, IS correct. And the MD is hereby pardoned, discharged, and acquitted\u201d \u2014 sending the room into laughter.",
      ],
    },
    {
      number: 7,
      title: "Ritualists",
      paragraphs: [
        "Bepo remembers his earlier career at Beesway Group of Schools, where the director was Mr. Egi Meko. Bepo pointed out that the school\u2019s name should be \u201cGroup of Schools\u201d, not \u201cGroup of School\u201d. Meko refused to change it, claiming the name was divinely inspired.",
        "One night at 2:51 a.m., Bepo saw Meko and several men burying a live cow on the school grounds. When he tried to intervene, he was struck on the right wrist with a club and threatened with his own machete. Afterwards he was depressed and confused, wondering whether to report the director to the police and worrying about the cost of mobilising the police and handling court cases. He eventually left Beesway voluntarily.",
        "He also remembers Fruitful Future, the school he started with a colleague after his National Youth Service Corps. A parent named Mr. Ogo offered to perform a ritual \u2014 sprinkling corn for \u20a635,000 \u2014 to boost enrolment. They refused. Instead they kept fees low and had pupils teach their parents at home what they had learned each day, which reassured parents about the quality of teaching. Enrolment grew to over seventy pupils by the end of the third session.",
        "But damaged roads and a burst water pipe drove families away, and Fruitful Future eventually closed. Years later Bepo saw a news report: Mr. Ogo had been arrested for murdering a female client by burying her alive. She had paid him for a supposed infertility cure and demanded her money back.",
      ],
    },
    {
      number: 8,
      title: "Missions Unaccomplished",
      paragraphs: [
        "Bepo reflects on what he will leave unfinished. The first is the legal tussle between the families of two students, Banky and Tosh, which has lasted three years. During a Speech Day campaign for Social Prefect, Banky called Tosh \u201cthe son of an ex-convict\u201d. Tosh\u2019s father, Chief Didi Ogba, had spent 36 months in detention over an alleged misappropriation of a \u20a62.5 billion contract, but the court ruled he was not directly guilty. Ogba demanded public apologies; Banky\u2019s family refused, and the dispute went to court.",
        "The rivalry ran deeper than one insult. The boys had clashed in a JSS 3 Best Dancer competition, which Banky won 3\u20132; their mothers had fought over a PTA election; and their fathers belonged to opposing political parties.",
        "The second unfinished matter is the Invention Club\u2019s Breath Project \u2014 a five-year-old initiative in which students build phones from recycled panels and chips, supported by an NGO called Life Grid. Bepo fears his departure could derail it, and promises to come back for the launch if the students complete it.",
        "The prefect elections themselves matter to the school: they introduce students to democratic culture and leadership from an early age. Candidates are screened by a panel of academic and non-academic staff on academic performance, moral history, duration of attendance and fee payment status, and intent forms for the position of Head Girl cost \u20a650,000.",
      ],
    },
    {
      number: 9,
      title: "Laughing Waterfalls",
      paragraphs: [
        "Bepo believes students should know Nigeria through experience, before many of them leave to study abroad. The excursion programme takes them across the country: Owu Waterfalls in Kwara \u2014 the highest in West Africa at 120 metres; Ikogosi Warm Springs in Ekiti, discovered in 1852 by Rev. John S. McGee; Erin-Ijesha Waterfalls in Osun; Gurara Falls in Niger State; Yankari Game Reserve in Bauchi; the National War Museum in Umuahia; the Ooni of Ife Palace; and the ancient Sungbo Eredo defensive ditches in Epe-Ijebu.",
        "In Lagos they tour landmarks from Banana Island to Ajegunle, where Bepo tells the students, \u201cBeing born in a place like this does not condemn one to a life of penury.\u201d",
        "The chapter\u2019s high point is Badagry. The students visit the Akran\u2019s palace, the First Storey Building \u2014 built by Henry Townsend in 1846 \u2014 the first primary school in Nigeria, the Anglican Nursery and Primary School, established in 1843, and the Point of No Return. At the Black Heritage Museum, Bepo is overwhelmed by the slavery relics and begins to draw parallels between the historical slave trade and today\u2019s \u201cjapa\u201d emigration.",
      ],
    },
    {
      number: 10,
      title: "Passport Pains",
      paragraphs: [
        "Bepo had let his passport expire while he was reluctant to relocate. Now that he has decided to go, renewal is hard: COVID-19 delayed renewals, and the \u201cjapa\u201d rush has swelled the queues at passport offices.",
        "To avoid the Lagos crowds he travels to Ibadan, on the Lagos-Ibadan Expressway in a six-passenger Toyota Sienna from Ojota park. There he meets an agent called Tai, who runs a business centre and works with immigration staff as a paid intermediary. Tai charges \u20a6100,000 instead of the official \u20a670,000 for a ten-year, 64-page renewal.",
        "The process goes relatively smoothly, but Bepo\u2019s National Identity Number \u2014 his NIN \u2014 needs validation at a separate office, and network glitches delay that step for three more weeks, putting his travel date at risk.",
      ],
    },
    {
      number: 11,
      title: "Point of No Return",
      paragraphs: [
        "Stardom holds a three-day farewell for Bepo. On Wednesday, a novelty football match sees the staff beat the students 3\u20132, thanks to the biased refereeing of the games master, Mr. Ibe. On Thursday, students debate whether the arts or the sciences have contributed more to Nigeria\u2019s development; the SSS 3 students supporting the arts win, citing Wole Soyinka\u2019s 1986 Nobel Prize and Nollywood\u2019s contribution to GDP.",
        "On Friday, the grand finale features comedy skits imitating Bepo\u2019s mannerisms, followed by the Bata (Yoruba), Atilogwu (Igbo), Koroso (Hausa) and Canoe (Badagry) dances. The Eyo dance is not among them.",
        "During the Canoe dance, Bepo slips into a dream-like state, reliving the horrors of slavery, and screams \u201cNoooo!\u201d before the whole audience. He quickly covers it by saying no school could have done the dance better.",
        "Mrs. Gloss then reveals that Bepo arrived eight days late when her father, Chief David Aje, first employed him 24 years earlier \u2014 yet Aje saw promise in him and kept him on. She presents him with a domiciliary cheque of at least $10,000, the biggest farewell gift the school has ever given a departing staff member. Bepo breaks down in tears at the podium, echoing the opening assembly.",
      ],
    },
    {
      number: 12,
      title: "Dawn",
      paragraphs: [
        "On departure day Bepo checks his ticket carefully and leaves early \u2014 he once missed a flight after misreading the time. His landlord, Mr. Ogunwale, drives him to the airport with his grandchildren Jide and Kemi. Seven-year-old Kemi tells him, \u201cYou want to Japa!\u201d Four colleagues \u2014 Mrs. Apeh, Mr. Audu, Mr. Oyelana and Mr. Amos \u2014 meet him at Ikeja Underbridge and accompany him to Murtala Mohammed International Airport.",
        "After check-in for his Emirates 10:00 p.m. flight, Bepo dozes off at the boarding gate and dreams of the Badagry slave museum: slaves are tortured, marched to the Point of No Return and loaded onto a ship. A white man points at the vessel and tells Bepo, \u201cEnter!\u201d Bepo screams \u201cNoooo!\u201d and leaps from his seat, startling the airline officials.",
        "The narration reports that the plane takes off \u2014 then cuts to Monday morning at Stardom. Mrs. Apeh addresses a subdued assembly, and Mrs. Gloss tells the students that another principal will be appointed. A shout of \u201cPrincipoo!\u201d rings out at the gate. Bepo appears, grinning, arms wide open. The students rush to him, lift him onto their shoulders and carry him around the school as he cries, \u201cI am back! I didn\u2019t go! I\u2019m not going again! My heart is here!\u201d The title \u201c...Dawn\u201d mirrors Chapter 1\u2019s \u201cDusk\u201d: what seemed like an ending is a new beginning.",
      ],
    },
  ] as StoryChapter[],
  characters: [
    { name: "Bepo Adewale", role: "Principal of Stardom Schools", detail: "The hero of the novel: principal for 24 years, called \u201cThe Lekki Headmaster\u201d and \u201cPrincipoo\u201d by his students. Six feet two inches tall, fair-complexioned \u2014 \u201cas fair as salamo\u201d, the Yoruba word for a yellow ant \u2014 with prominent eyes, a strong voice, and a crucifix. He puts his left hand in his pocket while speaking, says \u201cother things being equal...\u201d before making a point, and created the Invention Club and the excursion programme." },
    { name: "Seri Adewale", role: "Bepo\u2019s wife", detail: "A nurse working in the United Kingdom, who wants Bepo to join her and their children, and shares stories of Nigerians abroad to prepare him for life there." },
    { name: "Nike and Kike", role: "Bepo and Seri\u2019s daughters", detail: "Living in the United Kingdom with their mother." },
    { name: "Mrs. Ibidun Gloss", role: "Managing Director of Stardom Schools", detail: "Daughter of the founder, Chief David Aje. Firm and sometimes harsh, she suffers from a painful buttock condition that needs frequent breaks from sitting. She presents Bepo with the $10,000 farewell cheque." },
    { name: "Mrs. Grace Apeh", role: "Vice Principal", detail: "Loyal and emotional, described as more of a sister than a colleague to Bepo. She takes charge when he breaks down at assembly and accompanies him to the airport." },
    { name: "Mr. Audu", role: "Fine Arts teacher", detail: "The comic relief of the novel, always ready with a joke. He gave Bepo the nickname \u201cThe Lekki Headmaster\u201d and defuses tense moments with humour." },
    { name: "Mr. Fafore", role: "English teacher", detail: "Earns \u20a6175,000 a month, lives in Ifo in Ogun State, wakes at 4:00 a.m. every day, and has twice won the Most Punctual Teacher Award. He is nearly sacked over the correct sentence \u201cAde as well as Jide comes early\u201d." },
    { name: "Mr. Jeremi Amos", role: "School accountant", detail: "Reassures the Managing Director that the school\u2019s finances are intact, and accompanies Bepo to the airport." },
    { name: "Mr. Oyelana", role: "CRK teacher", detail: "A devout Christian and one of Bepo\u2019s close confidants, who accompanies him to the airport." },
    { name: "Mr. Ayesoro", role: "Government teacher", detail: "Known for his prominent facial tribal marks, which frighten the pupil Bibi. Students nickname him \u201cMr. Owala\u201d. He is transferred to Stardom Hub." },
    { name: "Chief David Aje", role: "Late founder of Stardom Schools", detail: "Father of Mrs. Gloss. He hired Bepo personally 24 years earlier, even though Bepo arrived eight days late." },
    { name: "Chief Mrs. Solape Bayo", role: "Board chairman", detail: "The Managing Director\u2019s mother. She calls the cooperative \u201clike hanging a snake in the roof and going to bed\u201d and leads the decision to cap its loans." },
    { name: "Mr. Egi Meko", role: "Director of Beesway Group of Schools", detail: "Refuses to correct the school\u2019s grammatical name and is involved in burying a cow alive on the school grounds." },
    { name: "Mr. Ogo", role: "Parent at Fruitful Future School", detail: "Offered a corn-sprinkling ritual for \u20a635,000 to boost enrolment. Years later he is arrested for murdering a female client by burying her alive." },
    { name: "Banky and Tosh", role: "SSS 2 students", detail: "Rivals in the prefect election. Banky calls Tosh \u201cthe son of an ex-convict\u201d, and their families end up in a three-year court case." },
    { name: "Chief Didi Ogba", role: "Tosh\u2019s father", detail: "Spent 36 months in detention over an alleged misappropriation of a \u20a62.5 billion contract. The court ruled he was not directly guilty." },
    { name: "Tai", role: "Passport agent in Ibadan", detail: "Runs a business centre and works with immigration staff as a paid intermediary. He charges Bepo \u20a6100,000 instead of the official \u20a670,000." },
    { name: "Mr. Ogunwale", role: "Bepo\u2019s landlord", detail: "Drives Bepo to the airport on departure day, with his grandchildren Jide and Kemi." },
    { name: "Jide and Kemi", role: "The landlord\u2019s grandchildren", detail: "Seven-year-old Kemi tells Bepo on the way to the airport, \u201cYou want to Japa!\u201d" },
    { name: "Jombo", role: "Security guard", detail: "Reveals to the Managing Director that staff park their cars on the vacant land behind the school." },
    { name: "Mrs. Ignatius and Mr. Ibe Ignatius", role: "Parents at Stardom", detail: "Their daughter Favour, fifteen, is at the centre of the DNA case that ruins the family\u2019s visa plans. Mrs. Ignatius also offered to help Bepo with his own visa." },
    { name: "Mrs. Mary Ladele, Bibi, Tim and Love", role: "A Stardom family", detail: "Bibi has nightmares about Mr. Ayesoro. Her screams wake her siblings Tim and Love, and the family complains until Mr. Ayesoro is transferred." },
    { name: "Mr. Guta", role: "Parent of two children at Stardom", detail: "Objects to the sentence \u201cAde as well as Jide comes early\u201d in his son\u2019s notebook and demands Mr. Fafore be sacked." },
    { name: "Sola Kareem", role: "Former Stardom teacher, now in the UK", detail: "Moved to Manchester with her husband. She changed jobs three times in six months but values the free schooling and healthcare her children receive." },
    { name: "Jare, Hope, Riike and Akindele", role: "Nigerians abroad in the migration tales", detail: "Jare, a former banker, now cares for an elderly couple in London. Hope\u2019s plan for a master\u2019s degree falls apart when his wife stops supporting him. Riike did well in America and bought two houses in Ibadan. Akindele spent twenty years in America and returned penniless after a divorce." },
    { name: "Mr. Ibe", role: "Games master", detail: "Referees the farewell novelty football match, which the staff win 3\u20132." },
    { name: "Ikenna Egbu and Angel", role: "Students at the opening assembly", detail: "Ikenna tells the students about a school trip to Jos. Angel, the chapel prefect, hands Bepo the microphone." },
  ] as StoryPerson[],
  themes: [
    { title: "Migration and \u201cjapa\u201d", text: "The pull of better pay abroad and its hidden costs: broken families, hard jobs, debt and loss of identity. The same journey ends very differently for Sola, Jare, Hope, Riike and Akindele." },
    { title: "Dedication and service", text: "Bepo\u2019s love for teaching and his students finally outweighs money and comfort abroad." },
    { title: "Corruption and greed", text: "Bribery in passport renewal, ritualism, misuse of loans, and owners who fear their staff growing richer." },
    { title: "History and identity", text: "The slave trade \u2014 Badagry and the Point of No Return \u2014 is set against today\u2019s migration. Bepo\u2019s dream at the airport makes the parallel personal." },
    { title: "Life in an elite private school", text: "Demanding parents, school politics and the pressure on teachers, from Fafore\u2019s near-sacking to Ayesoro\u2019s transfer." },
    { title: "Family against career", text: "Bepo is torn between joining his wife and children in the UK and staying with the school he built his life around." },
    { title: "Patriotism and national service", text: "Bepo\u2019s return puts contributing to Nigeria\u2019s development ahead of personal gain abroad." },
    { title: "Superstition against hard work", text: "The cow burial at Beesway and Mr. Ogo\u2019s corn ritual are condemned; the novel argues for ethics and hard work instead of shortcuts." },
    { title: "Nigerian cultural heritage", text: "The excursions, the dances at the farewell, the proverbs and the sayings all show the richness of the country Bepo considers leaving." },
  ] as StoryTheme[],
};

/** Every word of the retelling, for tests that check the practice
 * questions against it: each question's fact must be findable here. */
export function lekkiStoryFullText(): string {
  return [
    LEKKI_STORY_NOTICE,
    LEKKI_STORY.title,
    LEKKI_STORY.author,
    ...LEKKI_STORY.intro,
    ...LEKKI_STORY.chapters.flatMap((c) => [c.title, ...c.paragraphs]),
    ...LEKKI_STORY.characters.flatMap((p) => [p.name, p.role, p.detail]),
    ...LEKKI_STORY.themes.flatMap((t) => [t.title, t.text]),
  ].join("\n");
}

/** Word count of the retelling (intro + chapters + characters +
 * themes), for reporting how substantial the story page is. */
export function lekkiStoryWordCount(): number {
  return lekkiStoryFullText()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}
