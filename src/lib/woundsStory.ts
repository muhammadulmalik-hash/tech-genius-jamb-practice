/**
 * Wounds to Wings — a study retelling of the novel.
 *
 * COPYRIGHT: the novel "Wounds to Wings: A Journey of
 * Reclamation and Rise" by Samuel Adekoya is copyrighted
 * (JAMB holds the copyright; published by Centurion
 * Communication, 2026). This file does NOT reproduce the
 * book's text and does not copy passages from any study guide.
 * It is an original retelling written fresh in our own words,
 * from the facts in the published study guides, so a student
 * can revise the whole story before answering the practice
 * questions in data/questions/wounds-to-wings.json and
 * data/questions/wounds-to-wings-batch2.json (70 in each set)
 * and the novel questions in the English bank. The page says
 * so plainly, and students should read their own copy of the
 * novel for the full story — the novel itself is the final
 * authority, and any detail here should be checked against it.
 *
 * Every fact in the retelling is one the study guides
 * establish. Where the guides disagree, the retelling notes
 * it: the missing jewellery is called a golden necklace in
 * the search scene of Chapter 4 and a bracelet in Ade's
 * retelling in Chapter 5 — the guides agree this is an
 * inconsistency in the book itself, and the retelling follows
 * the same wording in each place. The dead business partner
 * is called Mrs Clara in Chapter 7 and Miss Clara in
 * Chapter 8; the retelling uses Mrs Clara where the trial is
 * described and Miss Clara where the thanksgiving meeting is
 * described. Nagoma first warns that the muffled recording
 * cannot be used because it is not clear, yet Ade presents
 * it in court and the bailiff plays it clearly as evidence —
 * the guides flag this as another inconsistency in the book,
 * and the retelling reports both halves as they happen.
 * Where a guide's summary is thin (the closing message in
 * Chapter 11, whose sender the book does not name), the
 * retelling says so and asserts nothing about the sender.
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

export const WOUNDS_STORY = {
  title: "Wounds to Wings",
  author: "Samuel Adekoya",
  intro: [
    "Wounds to Wings: A Journey of Reclamation and Rise, written by Samuel Adekoya, is the official reading text for the JAMB Use of English paper in the 2027 UTME. The novel has 11 chapters and 64 pages, and Ade Deji tells his own story in the first person, looking back on the events that nearly ended his dream of becoming an eye surgeon.",
    "It follows Ade, a brilliant young Nigerian whose father dies suddenly, who is thrown out of his uncle's house on a false accusation, who refuses a criminal shortcut, and who rises — through the kindness of strangers and his own stubborn discipline — to become a licensed ophthalmologist. Along the way he saves the woman who mentored him, and in the end he operates on the woman who once threw him out, and forgives her.",
  ],
  chapters: [
    {
      number: 1,
      title: "Reality Check",
      paragraphs: [
        "The story opens in the Accident and Emergency Unit of a hospital, on a Monday morning. Ade, his father and his Uncle Deji were on their way to the zoo — a trip that was his father's gift to Ade for his excellent WAEC result, eight A grades out of nine subjects, the last one a B — when his father, who was driving, suddenly suffered a seizure at the wheel. His eyes widened, his lips parted in a gasp, his face stretched taut, his muscles went rigid and his hands fumbled at the steering wheel. Uncle Deji grabbed the wheel, parked the car, switched seats and drove at great speed to the nearest hospital as the seizure gradually stopped.",
        "At the hospital, nurses rushed out with a stretcher. Ade shouted that his father was not dying. One nurse wrapped her arms around his father from behind, her palm above his navel, and performed abdominal upthrusts, while another performed CPR, though her expression told Ade it was as good as helpless. A nurse reassured them that he would be fine. Uncle Deji stood by, his fingers clenched into helpless fists.",
        "As Ade waited outside the ward, his mind flashed back to a conversation with his school friend Jerry. Jerry had come to talk about an upcoming talent hunt competition and was scared: the other participants seemed more experienced, there was little time to practise, and he feared failure. Ade argued that many young people today chase illicit acts to get their own definition of success, and that money has become the top desire. He insisted that the history-makers saw wealth as a by-product of impact and zeal, not as the goal itself.",
        "Then their father came home — a man in his early fifties, greying hair, dark complexion, tall, wearing a crisp white shirt slightly rumpled. He had overheard part of their conversation. He explained that he had spent his youth working hard and was mostly too busy to spend much time with Ade's mother before her death, which caused him so much pain that he promised never to go a day without spending time with Ade, and promised not to remarry after his mother's death.",
        "Their father then taught them to be conscious of how they spent their time, their greatest asset, but not to get stuck regretting the past. He quoted Napoleon Hill: yesterday is gone forever, so make the most of today and tomorrow if you want to make up for lost time. Failure, he said, is not the opposite of success; it happens along the road that leads to success, and it only questions our determination. True success is not measured by how many people you surpass; it is measured by how much of your potential you unlock — someone with 60 percent potential who uses all of it to achieve 60 marks has done as well as someone with 70 percent potential who achieves 70 marks. He quoted Pablo Picasso, who said his mother told him that if he became a soldier he would become a general, and if he became a monk he would become the Pope, and that he became a painter and became Picasso. And he quoted Warren Buffett: we do not have to be smarter than the rest, we just have to be more disciplined than the rest.",
        "Then he told them the parable of Agbara and Ara. Two men were given 10 blocks to move to a far destination within 10 days. Ara said he was disciplined enough to move one block each day. Agbara said he was powerful enough to do it in two days, then went to the gym to build muscle. On the ninth day Ara carried his ninth block, while Agbara grabbed five blocks at once; his strength failed him halfway and he had to rest. The consultant rewarded Ara and waited a little longer for Agbara, but Agbara eventually arrived after the consultant had already left. Their father's moral was that hard work does not mean self-sabotage; it is doing the right thing at the right time, no matter what it costs. Then a second contractor offered double what Ara was paid, to transport just two blocks. Ara, in kindness, left the task for Agbara so he could earn a token — but Agbara had lost his strength and wanted to postpone, and the contractor was in a hurry and would not wait, so Ara did the job. Their father's conclusion was that opportunity comes to people who prepare for the future today, not to those who wait for the future to begin their preparation, and that we should carry out today's task as well as we can, because we never know which better task awaits us tomorrow. Jerry was no longer scared. He said he felt like he could take on the world.",
        "The chapter ends on that lesson. The father does not die in this chapter — his fate is still undecided when it closes.",
      ],
    },
    {
      number: 2,
      title: "Fragility",
      paragraphs: [
        "Uncle Deji walks into the reception, slow and deliberate, and whispers to Ade in a trembling voice that the doctors tried, but they could not save his father. Ade freezes, unable to speak. Uncle Deji hugs him tight and both weep — Uncle Deji has just lost his brother. Other relatives in the reception join in to console them.",
        "Uncle Deji reaches for his phone, saying he will call his wife, but Ade rushes to stop him: if he makes the call, then everything becomes true. Ade watches his father's body being wheeled along the corridor to the morgue, covered but recognisable. He wants to scream but gets no sound, and his legs will not move. His loudest thought is a question: what if he had not demanded so much for an excursion — guilt over the zoo trip he had asked for.",
        "A few hours later, Uncle Deji and Ade return home — three men left home, but only two returned. The father's body is kept in the mortuary, to be buried the next day. By evening the house fills with visitors, mostly strangers, plus a few of his father's friends — the news spread fast, although neither Uncle Deji nor Ade told anyone.",
        "Ade's mind goes back to a memory from a few months before his WAEC results were released — a Saturday morning after breakfast at the dining table. His father called him back, saying, Doctor, please come. They played their doctor game: Ade was the doctor, and his father was the patient with itchy eyes. Ade prescribed, writing a fictional address on paper, and called him Mr Mike. His father laughed and said that doctors do not get to know how to treat people after being given the title — the title is what they earn after several years of learning how to treat certain conditions — and asked, My doctor, please, where is your license?",
        "The memory explains Ade's dream. He wants to become an ophthalmologist, a passion born from curiosity about optics and light phenomena and his ability to spot small missing details even in a masterpiece. It was stirred at a talent hunt hosted by the company where his father worked as a secretary. One participant, a drummer with unique styles, captivated him — not just his drumming but his composure and perfect presentation. His assistant said the drummer knows not just how to beat the drum, but also when exactly to stop even without being told, because he does it to keep the audience's interest alive, focusing on what matters most. Ade applauded him and said the best dancers know when to leave the stage. When Ade stretched out his hand to shake the drummer's, the assistant shook his head and said he could not see that. His father whispered that he was blind. Ade learned later that the drummer was not born blind but suffered from an eye illness which was not diagnosed early. Since then, his passion to become an ophthalmologist had increased. His father always assured him he would achieve his dreams, and promised that it could not be so bad that he would not be able to afford Ade's education — instead, he would sell his car and trek so that Ade could drive safely on the path to achieving his dreams.",
        "By evening, some of his father's friends stay back and meet with Uncle Deji, and they conclude that Ade will live with Uncle Deji's family. Ade has no choice and expected it: Uncle Deji is the only uncle he has and his father's only sibling, and his mother was an orphan from an orphanage home, so he has no one else in the world besides him. Uncle Deji has two children: David, about fifteen — Ade is two years older than him, so Ade is about seventeen — and Simi, eleven, who has just completed JSS2, nice and accommodating.",
        "An autopsy note closes the chapter: his father died of asphyxia caused by a laryngospasm-induced airway obstruction, a rare life-threatening condition which reduced the oxygen supply to his brain, and because there was no immediate medical attention within thirty minutes of the incident, it led to his death. His father was not poor and not rich: he rented a house and owned a car. Ade's mother had already died before the story opens — she was an orphan from an orphanage home, and she died shortly after giving birth to Ade.",
      ],
    },
    {
      number: 3,
      title: "Through the Tides",
      paragraphs: [
        "Ade arrives at Uncle Deji's house. Mrs Deji embraces him warmly, greeting him in Yoruba with a fluent accent and a warm smile: Ekabo, baba okomi. Simi, a young fair chubby girl, collects his bag and says, Welcome, bro Ade. Uncle Deji introduces her: That's Simi, your cousin sister. David has just gained admission to university. That evening Mrs Deji cooks, Simi sets up a room for Ade, and he rests — but thoughts of his father, whose burial is the next day, keep him awake.",
        "Uncle Deji is a businessman with a small profile who travels often. Mrs Deji earns more than he does — from her profession and her drink business — and she bosses everyone in the house. Ade overhears her arguing with her husband: I am responsible for the welfare of these children, their school fees, your contribution was just thirty percent. She stops when she hears Ade, and walks fast to her room; Uncle Deji is left embarrassed.",
        "Months at home turn into a year, and Ade's days are only washing plates and cleaning the house. He repeatedly asks Uncle Deji about furthering his education, and asks to work; he even shows his uncle a letter to a nearby shop asking to work there as an attendant. Uncle Deji refuses: This will not happen under my roof — and squeezes the letter into the pocket of his tight-fitted jeans.",
        "One Saturday after breakfast, Mr and Mrs Deji call Ade to the dining room. Uncle Deji praises him as disciplined and hardworking, says he knows Ade's passion for education, and asks him to be patient until they gather enough money. Mrs Deji explains that her husband is travelling for a business deal as usual, this time for a long while — Just for about nine months, says Uncle Deji. She suggests Ade do something while waiting: work to save for school, or learn a skill; she offers him work in her shop. Ade chooses to learn a skill — it would make him independent, build his reputation, and let him earn without limitation, while working for money now without knowledge would leave him easily replaced. The following week Uncle Deji travels abroad, and Ade is enrolled in graphic design — he is drawn to it by his interest in colours and the light spectrum, and virtually everyone around needs it for their businesses and brands. His passion for ophthalmology still burns.",
        "His boss is Mr Gideon, open and welcoming, who leads a team of seven including Ade and rarely ignores any question, however trivial. Ade meets Amaka, a like-minded trainee who chose graphic design out of love while waiting for admission to study Nursing — she says she will not work as a graphic designer, but she likes it when she creates a piece, and her real passion lies in Nursing, a profession she chose to serve humanity. She brings her Nursing textbooks, and Ade joins her reading in their free time, gaining broader knowledge of Anatomy and medical-surgical nursing. It rekindles his dream.",
        "After about two months of training — colour theory, design principles, typography, software — Ade needs a laptop for the practicals, and his boss warns him: You are pouring water into a tightly knitted basket, because Ade only jots during practice and borrows Amaka's laptop. Ade tells Mrs Deji several times, and she does nothing. He cannot reach his uncle — he has no phone, and Mrs Deji always excuses herself by saying he called while Ade was away. Ade withdraws from the training, with permission, to hustle for two months to save for a laptop.",
        "He applies to work at Mrs Deji's wholesale drinks shop, for thirty thousand naira for two months. Used laptops cost around thirty-five thousand and fifty thousand naira; Ade plans to buy the fifty-thousand one, because the cheaper one will not accommodate the essential features — so he needs another twenty thousand. The shop closes at 7 p.m., and he negotiates with the manager, Mr Moses, to take a pack of drinks, sell them in pieces on the street, pay back after sales, and keep the gain. Mr Moses agrees: If you will not disappoint, then that's fine by me. The business does not boom, but it brings in money: about a week to the end of the two months he has nine thousand naira. His boss is impressed — nine thousand plus thirty thousand is thirty-nine thousand — and advises him not to lower his target to the thirty-thousand laptop just because it is affordable. Ade tells him about a kind man he met while hawking, Mr Fredrick, who promised him five thousand naira. His boss quotes a Yoruba adage — The child who spreads his arms is the one we carry — and adds the remaining six thousand himself. The total is nine thousand plus thirty thousand plus five thousand plus six thousand: fifty thousand naira.",
        "Simi wants to learn graphic design too, and Ade includes her in his plans. David is always hostile and unaccommodating; when Ade asks to use his phone to reach his dad, David snaps: Your Dad? Our Dad? Or My Dad? I don't get.",
        "The day after a sleepless night of joyful planning, on a beautiful Friday, Ade goes at 4 p.m. with Simi to Mrs Deji's office, on the second floor of a two-storey building. The nameplate reads Executive Officer Deji Molara; the office is well furnished, with a bookshelf of legal books and about four awards bearing her name. Mrs Deji welcomes him warmly and slides a car key across the desk: open the boot, raise the first carton, take the folded paper. In the boot are three cartons of noodles and other foodstuffs tied in big black polythene bags. The folded paper is a receipt for forty-six thousand naira. Mrs Deji says: So, those foodstuffs, they are yours. I added to your pay and purchased them. His thirty-thousand-naira pay is swallowed by forty-six thousand naira of foodstuffs charged to him. Simi is shocked, and Ade walks out heavy-hearted, disappointed and maltreated by a woman with a big brain full of knowledge of laws but a small heart that broke them with ease. She had also once shown Ade a text from his uncle pleading with her to bear with him and keep caring for Ade till he returns, as the deal was not yet sealed and he had almost spent all he had.",
        "After that, Ade is ordered to quit the training — a decision between the couple, neither of them willing to keep catering for him; the uncle's deal has drained him, and Mrs Deji, who stood in his place catering for the children including Ade, now feels drained. One afternoon she tells him: Those who scurry between cars on that street are way better than you who carry a big dream in his little heart but with small arms to achieve. You had better join them as long as your shelter matters. Ade becomes a full-time street hawker, earning more than the shop salary, and responsible for about eighty percent of the expenses. He pauses revising his dreams; shelter and food matter more.",
        "Simi keeps his dream alive: she promises him a Medicine book every Friday from her school, and she keeps her promise. Every Friday Ade gets a book, but he cannot cope — after hawking all day, stress makes the letters blurry, and he falls asleep on the open pages. Through Simi, Ade gets an invitation to visit Mr Fredrick's house. One night Simi sneaks into his room and hands him an envelope — a short letter: Ade, I hope you are doing good? Would you like to come over tomorrow? We can talk and chat about everything that's been happening? It is signed Best regards, Mr Fredrick Induibuisi. Simi explains that Fredrick is her school counsellor, a very nice man, who knows all about Ade and has been asking about him.",
      ],
    },
    {
      number: 4,
      title: "Reasons and Reality",
      paragraphs: [
        "The next day, Ade is ready by 7 a.m. to meet Mr Fredrick — dressed as for hawking but more presentable, in blue jeans and a T-shirt, with a bag that used to hold his hawking money and now holds a small jotter and a pen, for notes. Simi jokes: Go with more than one pen, Mr Fredrick is a talkative when it comes to coaching.",
        "At about 8 a.m. Ade walks through Fredrick's door. Margret, Fredrick's maid, welcomes him politely and seats him on a sofa; Fredrick is in the library and will be out in thirty minutes. She asks for the bowl of drinks he carried — he brought drinks, and she takes them to the kitchen — Fredrick paying, as Simi predicted. While he waits, Ade looks around the sitting room: comfortable furniture, a good interior, curated photos — about three framed pictures of Fredrick beside the staircase of an airplane in an airport; family photos of two children, his wife lives abroad; and on top, a wedding picture.",
        "About twenty-five minutes later the library door creaks open, and Fredrick signals him in. Ade, a Yoruba man from the southwest where males prostrate, hesitates — Fredrick is Igbo — unsure whether to bow, shake hands, or answer. His leg hits the threshold, he falls forward, and his hands touch the ground as though prostrating. Fredrick, on his feet and smiling, says: I'm impressed. What a regard for culture. He helps Ade up and embraces him warmly. Fredrick tells him Ade has demonstrated value in his culture, a gift many take for granted in the name of modernisation.",
        "The library has a large circular table between them, and books in chaotic piles — open, pages marked with highlighters, worn from frequent reference. Ade picks up a small sticky note with Fredrick's daily agenda, handwritten with the time for each task. Fredrick's time-management method is five minutes of morning devotion to draft it, so no time is wasted. Plans must be written, not kept in the brain: the brain is like the only nurse in a small health facility — when a casualty with severe bleeding and a man with a headache arrive together, the nurse attends to the bleeding man first, because the brain must prioritise vital functions like heartbeat and respiration over reminding you of your schedule. His father used to say: You can't just blame your brain, the owner who could not offer it assistance is the one at fault. As a boy, Fredrick bought a sticky note with hard-earned money and wrote his agenda — having something to lose drove him to act. He starts with the simplest task, even the time he will eat, ticks it off, and the joy of achievement inspires more — for example, to read a boring book: first Put the book on the desk, then Open the page, then Read at least two pages. Consistency lets us do things without motivation: Motivation only gets you started.",
        "Fredrick asks about SMART, and Ade recites it: S for Specific, M for Measurable, A for Achievable, R for Relevant, T for Time-bound. Fredrick quotes André Gide: Everything has been said before but since everyone refused to listen, we have to keep going back and beginning all over again.",
        "Ade reads Fredrick's agenda aloud: meeting with Ade for one hour; the next hour to communicate with his wife abroad; then a thirty-minute nap — and they laugh.",
        "Then they talk about admission. Ade says: Sitting across the table before you sir, is a future competent ophthalmologist, sir, gifted at that. He confesses he does not see himself achieving it daily; he lives in hope that change and relief will come. Simi borrows books for him weekly, but stress puts him to sleep on the pages. Mrs Deji gives him no time to read. Fredrick knows about the books — he has been giving them to Simi, which is why he decided to meet Ade. The best way to express our faith is to prepare for what we pray for. Read a little each day rather than covering much at once; manage the little you have — One minute, when utilized, is better than hours one cannot account for.",
        "Fredrick shares his father's teaching: his father's worst day was not insult or embarrassment — insults could teach, and contribute to growth. His worst day was the day he wakes peacefully, breathes well through the whole hours of the day, but goes back to sleep at night without learning anything. His analogy: a mild wet bucket gets dry when it is not replenished; Ade, as little as a drop of water, when dropped consistently, can fill a tank that quenches the taste of helpless souls.",
        "With about thirty minutes left, Fredrick brings a book and an image from the bookshelf: a weary man, apparently in his mid-forties, in tattered attire stained with blood, holding a gun — a hunter, his body bearing several wounds, deep gashes and lacerations on his arm, chest and legs. It is an artwork of a fearless hunter who demonstrated the impact of having reasons greater than reality. His story: a strange wolf scared the farmers out of their farmlands, everyone was running out of foodstuffs, and there was starvation; the king implored the hunters to find a solution. Every hunter who volunteered returned wounded; the villagers pitied them and shared their stored farm produce as compensation. Then a hunter who had just healed from his previous wounds, but still had scars, promised the king he would bring the wolf's body. He observed the lacerations of the defeated hunters: six was the highest any had; he felt he could endure a seventh — but the wolf was not tired even after an eighth laceration, and he withdrew in pain, because his brain had registered seven as the limit. On his second adventure he analysed his reasons against his reality: the fierceness of the wolf, the pain — against his reasons: to solve the problem; the young should feed well, the old should spend little time in peace, not starvation; the pain was felt by him alone, but the solution would bring joy to many souls. My reasons are bigger than the reality, so I had to get my mind off the pain and focus on my reasons. He killed the wolf, returned with its body swung over his shoulder, breathing heavily, his legs barely moving; he fell before the king, and the villagers jubilated.",
        "Fredrick's conclusion: When you have a reason greater than your reality, then no challenge can stop you from achieving your goal. Those who tell their stories with their wounds are still trapped by it and can only gain pity from listeners, while those who inspire the world are the ones who tell their story with their scars. Scars are marks of healing from a previous wound — a sign of resilience. Your story will only inspire the world if you share it when you have overcome adversity. If you share it while you are still in adversity, you will only earn pity. He ends: Whatever dream you have to impact the world, work towards it as if your life depends on it… In your hands, you have that power and time to create your story. I advise you to create a story that inspires the world and not one that evokes pity.",
        "The meeting ends, and Fredrick gives Ade a small Nokia phone with a memory card — a breakthrough later. Ade leaves determined: living with Mrs Deji becomes less hard, not because she changed, but because he realised that focusing on her attitude, which was out of his control, made him lose focus on the little things he could control. Fredrick is supportive: he increases the items he buys from Ade, buying every three days, so Ade can rest and read more books in his house.",
        "After a few months, Uncle Deji returns from abroad, and Ade stops hawking. Acting on Fredrick's advice, with Uncle Deji back, the home is peaceful — until one Monday morning. Mr and Mrs Deji are dressed for an event; virtually everyone is home, including David on holiday. Mrs Deji, in a lace dress and elegant makeup, shouts: My golden necklace is missing. After searching almost everywhere, she orders Ade and David to bring out their bags. Uncle Deji objects — she only has to check well — but they bring the bags. Ade returns to the kitchen to continue working when Mrs Deji exclaims: Ade, what is this? — pointing at a small piece of paper, a wrap, in his bag; a small quantity of white substance spills out. I found it in your bag, Ade. Ade says he does not know what it is, he never kept powder. David says: Mom, it's cocaine! Uncle Deji springs up: Cocaine or what did I just hear? Mrs Deji bursts into tears: Honey, it's cocaine. Ade is now dealing with drugs… teaching my children bad things in our absence. Uncle Deji, in uncontrollable anger, picks up his phone: NDLEA people would be here right away! Mrs Deji snatches the phone: No, honey… that might be brutal. I feel we should settle it another way. Let's send him out instead. He should find his way before he initiates David and Simi into it. Ade falls to his knees pleading — he does not take drugs, he was not brought up that way — and Uncle Deji walks angrily into his room. Mrs Deji orders him to pack his loads and leave: You'd better pack your loads and leave, you bad child, before my husband returns. Ade wraps his arms around her foot, begging — he has nowhere to go, Uncle Deji is his only uncle — and she kicks his hand off her leg, walks away, and warns him never to come back. The chapter ends with Ade thrown out.",
      ],
    },
    {
      number: 5,
      title: "Through the Milestone",
      paragraphs: [
        "Ade is thrown out, and his uncle's words echo in his head: NDLEA people would be here right away! He walks down a busy street, not in despair, but with resilience, under a scorching sun, rejected and invisible, just like a soul lost in the city's vastness. First he goes to Mr Fredrick's house — but a new family now lives in the rented apartment: we got here through an agent, they tell him; they do not know Fredrick.",
        "He hunts for a job, shop to shop, café, hotel, small restaurant — few job offers, and a large flood of applicants. The refusals come the same way each time: I'm sorry, we have our staff on ground, and Sorry please, we are not hiring right now, but you could check the next buildings down the street. The sun sets, and he is exhausted and hungry, wondering where to pass the night.",
        "Then he sees a big, well-designed, well-maintained building, with vibrant ornamental plants in the front garden. A sign reads The Pathfinder Orphanage in bold golden letters. He rests on a nearby bench. The name strikes him: it brings back his father's story of meeting his mother. His father had returned from work one afternoon and visited an orphanage with a token; as he was leaving, a beautiful lady called his attention, handed him a card, and encouraged him to visit the charity home more often. That lady was Ade's mother — an orphan raised in an orphanage, who had returned to spend one of her university breaks there when his father met her. Ade wonders if this is just one of its branches in a different location. He whispers: May their souls both rest in peace.",
        "He concludes that none of it is by chance — being tossed out, and finding himself at the orphanage where his mother was raised, could not be mere coincidence. His interpretation: the maltreatment and the tossing out are the process, and the orphanage is the purpose — he has generations to save, and determination bridges the two, so that no generation born of his loins will go through what he experienced: I felt the pain. If my descendant feels it, then it becomes a waste of time and struggle.",
        "A small Honda with tinted windows obstructs his path. A familiar voice calls out: Hey, wait up. It is Jerry, his secondary school friend; they lost touch after his father's death. Jerry has an oval-shaped face and a golden-brown complexion, with brown eyes and thick lashes. He notices Ade's dusty body and tattered bag, and asks what is wrong. Ade gets into the car; a guy from the back seat opens the front door. There are three guys in the back seat — Jerry calls them my loyal guys. Jerry drives slowly and asks after his uncle; Ade pours out his story: he was sent out over an allegation he knows nothing about — he was called a cocaine dealer.",
        "At Jerry's house, two guys open the door and a third holds a briefcase. The sitting room has cream-coloured walls, with strategically positioned sofas flanked by black armchairs. Ade is given a room and a shower, and then sits at the dining table. Jerry serves spaghetti — the same spaghetti he cooked back then, when Ade visited — and one of the guys says: Boss na better cook o. Ade explains the allegation: Mrs Deji claimed to have found cocaine in his bag when she was looking for her missing golden bracelet. His uncle wanted to call for his arrest, and eventually Ade had to leave. (The jewellery was called a golden necklace when it went missing in Chapter 4; here Ade calls it a bracelet — the guides agree this is an inconsistency in the book itself.)",
        "Ade asks what Jerry does, and whether he can join. Jerry whispers: We do strategic robbery, though considerably. A guy opens the briefcase on the dining table: bundles of cash neatly arranged. The most muscular of them lifts his shirt, and a pistol is tucked in the waistband of his trousers. Ade quivers, his heart races — he could bet that he experienced tachycardia. Jerry calms him: We mean no harm, and as you can see, we are just trying to look professional. Or how would you recognize a farmer who goes to the farm without his cutlass? He brings out a pack of cigarettes and lights one: We are one family. A cocaine dealer and an armed robber. He dances a disco dance to mock Ade: Ade, let's work together.",
        "Ade refuses: I reject it! Work with who? Is this you, Jerry? … The son who was brought up in a very good home? Jerry answers: I like you, you are used to proving your 'A's in history. So, you want to die in poverty? Ade shouts: I have no interest in your job. And I urge you to turn a new leaf! Jerry answers with the image of a mature tree: A new leaf? Why should you water your plant for long, when you have right beside you, a mature tree offering you its fresh fruits to pluck from — sweet fruits at that? You have not yet started the business and you are already being called a cocaine dealer? Ade answers: Whatever I'm being called does not change the real me, Jerry, neither does it indicate my direction in life. And I refuse to succumb to the mentality imposed on us that has made us believe that success is easy… He quotes Norman Cousins: The tragedy of life is not death but what we let die inside of us while we live. Jerry laughs: Whether far or short, it will be called a destination, Ade. Even the journey of a thousand miles like we were told in the school days, begins with a step. And this might just be your chance, Ade. Ade answers: I rebuke you, Jerry!",
        "Jerry puts his arm on Ade's shoulder; Ade flings it away. Jerry says Ade has talent for the job — he is good at marking the right target; in secondary school sports he always came first in throwing the javelin — You might not miss any target when you handle a gun, Ade. Ade tries to escape; two guys block his path, and a gun is pressed against his skull, held firmly in a tightly clenched fist. Jerry sits still, unmoved. Ade closes his eyes, and hears: Set him free. Let him go. Ade runs, covering miles as night falls, holding his breath most of the escape.",
        "He stops in front of a massive three-storey building, a sprawling compound bordered by white fences, with a large black gate and a small inset door to one side. It is a hotel. He crouches behind a large pillar supporting the gate to rest. He pulls out his phone and turns on the recorder, wanting to sing and pour his anguish into a melody. The gate creaks: a huge man steps out, a car pulls up, and the man gets in. The driver asks: What's the update? The man answers: Well, … I, Dominic Otche, have perfected my part. They've all gotten their pay. The driver calls him the smart killer. Dominic says: At least I killed for our sake, didn't I? The driver answers: Abi for your sake. … So, why do you want her to suffer now? Dominic says: The fools need wisdom. They laugh, and drive off. Ade drifts into a deep sleep.",
        "The chapter closes on his father's teaching: Beauty and character or attitude are like the exterior and interior views of a building respectively. The exterior view might captivate one's attention but the interior is what tells the wise man if the building is worth buying or not. Your mum was just a good symphony of both beauty and good character. Ade's phone is a button phone with no SIM card yet, only a memory card.",
      ],
    },
    {
      number: 6,
      title: "Gratitude",
      paragraphs: [
        "The next morning, just as the sun rises, Ade jumps up and grabs his phone. At about 6:30 a.m. a strange man approaches at the front of the gate, close to where Ade placed his head. His leather shoes are almost worn out, and he holds a large torchlight in his right hand. His attire and stride mark him as a gateman; he must have watched Ade sleep. Hey! Slumber, you're awake, he says in a firm voice, a mix of concern and authority, pointing the torchlight at Ade. You've been so deep in your sleep through the night. His Hausa accent is unmistakable.",
        "Ade greets him and apologises; the man asks where he is from, who he is, and what is in his bag. Ade opens the bag — Just my clothes, sir — and the man inspects it. Asked again who he is, Ade says: I'm Ade Deji, sir. I'm just an orphan looking for somewhere to stay. The man asks about his relatives; Ade stammers as the memory of his eviction returns. The man's tone softens; he pats Ade's shoulder: You can come with me.",
        "He leads Ade into the hotel compound — a luxurious building, ample space, quiet and seemingly empty, three cars parked in the garage. The gateman's office is attached to the fence, its entrance facing the gate. He tells Ade to wash his face at a small tap beside the office, brings a bench and a bottle of water. Ade gulps it like a parched man who had stumbled upon a river after crossing a desert, and hands back the half-full bottle, thanking him. The man says: We are like books that shouldn't be judged by their covers. Appearances don't reveal true character, that's why I took this risk. He adds a Yoruba saying: If we close our eyes for the bad ones to all pass by, we wouldn't know when the good ones will also pass by. Ade says his dad taught him that saying before his death — it was meant to advise people to heal from past experiences with those they think wronged them, and to encourage doing good for goodness' sake.",
        "The man asks Ade to remind him of his name, then introduces himself: I am Nagoma, Nagoma Maikasua. He pronounces the s in yes almost like a faint t. He is from Katsina State. In his culture Nagoma means tenth child, and Maikasua, his father's name, means a child born on market day. Ade is surprised — You are the tenth child, sir? — Well, yes. They laugh and shake hands; Nagoma asks Ade to share his story. Ade tells him his struggles, his painful eviction, and his time at Jerry's house. Nagoma embraces him: Life can be like that, Ade, but we shouldn't let it define us. Pain builds us, and it might just be what you need to grow. His father's saying: Some things don't happen by coincidence. We didn't meet by coincidence. Then he adds: about two weeks ago someone died in this same hotel in one of the rooms — But you, you slept outside, deeply, without interruption. Be grateful for that. Ade bows his head and whispers: Lord, I am grateful.",
        "Nagoma's face reminds Ade of Fredrick's, except for a moustache and a distinct accent. Nagoma quotes John Lennon: Everything will be okay in the end, and if it's not okay yet, it's not the end. He explains: If it's not okay yet, there are still lessons to learn. Keep pushing through, and don't let the pain and struggles go to waste. Success isn't easy and suffering doesn't guarantee it, but it equips us to maintain it. Determination, coupled with hard work, is what makes the difference. I wish someone had told me this when I was younger.",
        "Ade thanks him: Crossing paths with you is truly a blessing. Nagoma speaks of his mentor, Mrs Bunmi: You know, my mentor, Mrs Bunmi. … She once told me, If it takes you more struggles to achieve what others have achieved, it doesn't mean you're on the wrong path. Celebrate your resilience and embrace your tenacity. You're paying the price for future generations, a price they won't have to pay. That makes you the hero of your generation. Only a few, the history makers, choose to do things differently.",
        "Asked about his plan, Ade says: Actually, sir, I aspire to be a medical doctor, an ophthalmologist to be precise. But for now, I'm willing to do any work I can find, to save up and further my education. Nagoma is impressed and invites Ade to stay a few days; they will not see the hotel manager for now — the manager is away. The owner, Mrs Bunmi, is kind and generous, with a gift for recognising potential in people and bringing it out. She's a leader, not a boss. Her compassion and integrity inspire us all to give our best. Sadly, she's in prison now, awaiting resumption of her trial. There was a business deal with two friends who were partners; the deal was almost successful when one died, and the other accused her of murder. Ade whispers: Manslaughter?",
        "There is a knock at the gate. A middle-aged woman walks in balancing a tray on her head, with the aroma of freshly fried akara. You're quite late today, madam. Good morning, Nagoma says. It's almost 9 a.m. I'm supposed to eat by 8 a.m. She apologises, and says she brought his favourite to make up for it. She cuts a loaf of bread, unwraps five pieces of akara, and places them inside the bread. Nagoma says: Just give me the usual, please, then Please give him the same as mine — a local burger. The vendor packages Ade's, and leaves.",
        "As he eats, Nagoma says: So, Ade, you will work with me for now. I have about 1,500 chickens and I have a water factory where I would like you to work. You can easily learn to work in a factory, but poultry requires extensive training as far as I am concerned. You know, it's not easy to care for those fragile lives. When we just started, we recorded 200-plus deaths. I felt bad, and since then, I promised to hire experienced people only. Not until the fourth bite does he add: I can have you resume at my factory, Ade. Ade prostrates in gratitude: I am very grateful, sir. Thank you very much, sir. Nagoma laughs: You this Yoruba boy. … We all need to be reminded to value our culture. I love that, Ade. Keep it up.",
        "Ade asks why Nagoma works as a security man despite all he claims. Nagoma says wealth — which he does not think he has yet — should not change his attitude even if it alters his physical look: My skin can be better, but the principles, the meekness, and the standards around which I acquired all I have are still maintained. It does not change the real 'me'. He adds: If I don't hear my accent, I don't feel my presence. Sometimes, I just feel like one of my cleaners because I am not better than them. I know that if they can be committed to doing what I chose to do, they can achieve what I achieved too. Then he reveals: I am not the gateman anyway. I am the driver. I drive Mrs Bunmi, the owner of this hotel and my great mentor. Ade stares at his shoes in surprise. Nagoma laughs: Yes, the one who rolls the steering.",
        "What he learnt under Mrs Bunmi's mentorship: in his third month with her, she told him that if he wanted to continue working with her, he has got to mind his business. Some weeks later she asked him: Mr Nagoma, if you die driving me, do you think your children will inherit my cars? — It was a hurtful truth to me. She continued: I can give them many cars, but none of them will say they inherited them from you. It is a truth many employers find hard to reveal. She told him every moment of regret is another time cast into a wasteful jar. Under her mentorship, I have achieved a lot.",
        "He stands and heads to his office: Due to the ongoing trial, the hotel is experiencing a hard time as there are threats around. The gateman left, so I decided to take over. He adds: I know she's got to get out of that place. Her soul does not belong there. … I will be there next week when she's to appear before the jury. Ade asks: May I come with you that day, sir? Sure, you can. Nagoma goes completely in.",
      ],
    },
    {
      number: 7,
      title: "The Verdict",
      paragraphs: [
        "Arise! The bailiff calls the court to order, and the door behind the bench swings open. A female judge in a black robe enters; her long curly judicial wig sits firmly, covering her ears and most of her neck, exposing a little grey hair on each side. Her confidence commands attention. The murmur dies to complete decorum. The advocates are ready, the witnesses are present, and rails separate the relatives and supporters from the rest, including Ade and Mr Nagoma sitting beside each other.",
        "Nagoma whispers, pointing at the woman at the defendant's table: That is Mrs Bunmi. Ade has never met her physically, but Nagoma's sharing has created an inspiring image of her. She lost her husband twenty years after her marriage. She has two children outside the country: one in the UK, one in Canada. Mrs Bunmi is in her mid-forties; Nagoma, a thirty-six-year-old man, explains this. Nagoma points at a man a few rows ahead: And that's the wicked man, a liar.",
        "The judge takes her seat, her table flanked by the Nigerian flag and the court seal, a gavel at the right-hand side. Everyone sits except the defendant, who remains standing throughout. The prosecution rises: May it please Your Lordship, Barrister Tony Otche, appearing for the prosecution. The defence: May it please Your Lordship, Barrister Jide Bode, appearing for the defendant, Mrs Bunmi Akintunde, who is present in court.",
        "Otche says the defendant is accused of poisoning and murdering a mutual friend during their last meeting. The complainant, Dominic, reported the incident to the police, believing the defendant deliberately poisoned the deceased's drink during the gathering. He asks to call the complainant to the stand. The judge says: Go ahead.",
        "Otche says he will begin with a series of close-ended questions. The defence springs up: Objection, my lord! I would suggest that we do not tolerate close-ended questions, as they might be manipulative, giving no room for my client to fully express herself. The judge says: Objection overruled. Otche asks Mrs Bunmi: Are you the waiter of the same hotel where you happen to be the CEO? She begins No, but… and he raises his right hand to stop her: I don't need a story. That was a close-ended question, please. He continues: Number 2. When one of the waiters of the hotel offered a helping hand with the drink, you declined, and immediately after the meeting you had with your partners, you had the drink replaced. Yes or no? Yes, she murmurs. Did you drink from it? No.",
        "The defence objects a second time: his client does not drink alcohol, which was ordered by her partners, and she had the drink replaced to maintain accurate sales records in the hotel; it was her pleasure to sponsor the meeting herself. Objection overruled. Otche asks how a highly regarded CEO of a prestigious hotel with no intention to murder could stoop so low as to take over the job of an employee, a room service worker, and serve the very drinks which got Mrs Clara killed. He asks to call Miss Zani, the room service staff, to the stand. The judge asks the relevance; he explains that Zani was present on the day of the event leading to the death of Mrs Clara, the same person who offered help that the defendant declined. Proceed.",
        "Kai, Zani! Nagoma exclaims, his eyes widened, his lips parted in surprise and disappointment as Zani walks to the stand. His voice echoes through the courtroom, interrupting the decorum. The defendant spins around. Just then the man a few rows ahead turns around too — the complainant, a light-complexioned man. He gazes at Nagoma, his eyes meet Ade's, and Ade freezes; his jaw drops. It is the same man who walked out of the hotel's gate before Ade fell asleep — Dominic Otche — wearing a smile that expressed one's happiness for the fall of others. Memories flash: Ade remembers part of the conversation, and heard Dominic pronounce death that night. This man is the murderer, not Mrs Bunmi.",
        "Nagoma whispers that Zani is a betrayal: This is a lesson that not everyone claps for us. Most applause is just a sound effect produced by two palms jammed together, not a genuine expression from the heart. Ade whispers: Can we meet outside, Sir? Nagoma is surprised, but Ade insists: What I have to share is more important, please. He stands quietly, bowing to the judge, and walks out, Nagoma following.",
        "Outside, Ade says: Mr Dominic is the murderer. He explains: I heard him talking about it that night. A car came to pick him up at the hotel's entrance, and I heard them talk about it. Nagoma doubts it — it has been a long time since Dominic visited the hotel after the incident — but Ade is sure: He is tall and huge. I saw his face. Were you in the hotel that night? Nagoma thinks, and remembers: Yes! Yes! … I think I remember now. Is this same Zani. I went out that night, and this same Zani volunteered to secure the gate on my behalf. No wonder I didn't meet her on my arrival; I thought she left because of my lateness. Ade says: Well! I think they all got their prices. I heard that too. Nagoma asks what to do: Mrs Bunmi is innocent and has to be out of here. Can we tell the court about this? Ade asks. It's not acceptable. Do you have any proof? Proof? Ade thinks. Yes, evidence.",
        "Ade admits he has no evidence: he wanted to record a song on his phone when he was distracted by Dominic's emergence. Record? Nagoma's eyes widen. But did you manage to turn it on? I didn't. No. Ade brings out his portable Nokia mobile phone: I'm not sure I did. Nagoma grabs the phone, scrolls through the saved voice records, playing each one. He stumbles upon a muffled audio: Yes, that's it! Ade shouts. Yes! Let's hear it, that's the conversation. He is overjoyed — I didn't save it. I couldn't remember turning on the recorder. Nagoma says: We can't use it either, Ade. … It's not clear. We can be sued for calumny if we attempt to use it. Ade's breath catches: Sue? … So, what do we do now? … But his voice murmured in the recording.",
        "Without a response, Nagoma drags Ade back into the courtroom. As they are about to enter, they see Barrister Jide assuming his seat — he seems to have just delivered a speech. Nagoma's gaze meets Zani's, and before he pulls back Ade hears him say Allah nai zai baki lada, a Hausa expression. They quietly return to their seats.",
        "The judge asks: Does anyone from relatives or friends have anything to say? Mrs Bunmi spins around and stares at Nagoma, her face crumpled, her mouth in a sorrowful grimace, her sunken eyes with dark circles beneath welling with tears. The verdict is yet to be passed, but the difference in both lawyers' presentations makes it obvious who would win. Dominic keeps his gaze on Nagoma, trying hard to force a smile. Nagoma cannot help it; tears roll down his cheeks.",
        "Yes, I do! Ade springs up with courage beyond understanding. Everyone looks. He looks at Nagoma, whose eyes hold despair turning to hope, unspoken words Ade reads as Please take the risk, this is the best we can do to help her. Ade faces the judge: Your Honour, Mrs Bunmi Akintunde is innocent. If I may be allowed to take the stand, I have my evidence to prove my point. The judge permits him: Proceed.",
        "As Ade walks to the stand, his eyes meet Mrs Bunmi's — surprise and sorrow. The complainant, Dominic, stares indifferently. Ade is guided through sworn testimony to confirm the truth in all he has to present. He introduces himself, narrates part of the event — including the conversation between Dominic and his friend — and then presents the voice record. The bailiff assists with the audio equipment, and the murmuring voice record is surprisingly clearly presented before the jury as evidence. There is a sudden change in the atmosphere; noise from the relatives in surprise disrupts the decorum. Ade's eyes lock with Dominic's: his face is full of shame, his fist clenched as though trying to fight back his emotions. (The guides note the inconsistency here: Nagoma first warned that the muffled recording could not be used because it was not clear, yet Ade presents it and the bailiff plays it clearly.)",
        "As Ade walks down from the stand, Nagoma runs up and hugs him — a warm heartfelt embrace. Across his shoulder Ade sees Mrs Bunmi and her lawyer Barrister Jide, smiling with overwhelmed thankfulness. The bailiff calls the court to order, and the judge delivers the verdict. The sharp crisp sound of the gavel marks the end of the jury. We had a victory at last.",
      ],
    },
    {
      number: 8,
      title: "The Written Words",
      paragraphs: [
        "The chapter opens with an epigraph: Don't give up on your dreams, you might just be the blessing the next generation of stars need to shine — Samuel Adekoya.",
        "A few days after the trial, Mrs Bunmi hosts a meeting in her house. Present are Ade, Mr Nagoma, the lawyer Barrister Jide, and about five hotel staff who stood by her throughout the trial. Mrs Bunmi shares her experience and struggles during detention, and her gratitude: I learned to appreciate my liberty the most. I didn't know there would be a period when fear would grip me and all of a sudden, everything I had accumulated would mean nothing to me. … I became aware of the difference between genuine love and conditional love. I became more aware and more educated on how valuable and priceless the people who love me for who I am are. Barrister Jide says: Mrs Bunmi fully expressed her resilience and perseverance during that period. She's an epitome of hope and a woman of integrity. I am glad to have worked with her on this case. We are thrilled to see that the truth came to light and the right verdict was delivered. Nagoma responds in Hausa, Mun gode Allah — we thank God — smiling. One of the staff serves drinks.",
        "Then the full backstory comes out. Mrs Bunmi, Miss Clara and Mr Dominic were all members of the De-Classic Group, a conglomerate with a diversified portfolio. Mrs Bunmi was the largest shareholder and the chairperson. On the day of the incident, they met at the hotel's conference hall to celebrate a big achievement — the recent win of a private contract worth millions of dollars. Mrs Bunmi was the chief host; she had already got celebration wine, but could not refrigerate them, so she ordered chilled ones from the hotel, promising to replace them with the ones she brought. Dominic complained about the hotel servers and offered to fetch the drinks himself. Instead, Mrs Bunmi volunteered to serve them. The meeting ended in good health, but surprisingly Mrs Bunmi received a call from Dominic informing her that Miss Clara was dead upon arrival at the hospital. He claimed he drove her there in response to Miss Clara's strange reaction to the drink, and that the doctor confirmed she had been poisoned. The case went to trial after Dominic called for Mrs Bunmi's arrest, alleging she killed Miss Clara to increase her shares and gain a larger portion of the contract just won. (The deceased is called Miss Clara here, and Mrs Clara in Chapter 7 — the guides note this as a variation in the book.)",
        "Mrs Bunmi and Barrister Jide had worked hard to gather evidence: several interviews and security footage, but they found no valid evidence to prove her innocence. The first trial was adjourned. There was no valid evidence and no witnesses — not even from the hotel workers. The trial continued, and it appeared to be swinging in favour of Dominic. Ade says his intervention, and how he got the evidence, was nothing short of a miracle to him. It best explains how life can place one in inexplicable moments of serendipity.",
        "Mrs Bunmi thanks them: Nagoma, a special being and a brother who stood by me; the other employees who expressed their diligence throughout this period; and her lawyer: My able and competent lawyer, Barrister Jide, I am deeply grateful. You were my motivation throughout the process. Thank you for your greatest support. Then she turns to Ade: And… My gratitude would be incomplete if I failed to mention the great soul who God sent my way. Hmmm… I can't imagine being in that prison further, if not for Ade. What you did for me is priceless, and I don't just know how to express my gratitude the way it is in my heart. You came through for me when all hope was lost. Thank you very much, Ade. You didn't just save my life, but also, my reputation was restored. Tears run down her cheeks.",
        "Ade is uneasy and deeply touched. Barrister Jide speaks: Ade Deji — sounded with typical Yoruba intonation from Barrister Jide. He pronounced my name well, so accurately. The two vowels of Deji sounded do-do. That's very kind and courageous of you. Such an act presents you as a good citizen and a great humanitarian. He stands and walks towards Ade, and speaks about corruption: Whatever we do today doesn't just affect us alone, but also affects someone or people we may or may not know tomorrow. We should do anything in our capacity to fight corruption and correct bad characters in society. In that case, we should not be biased, as we do not fight a bad person, but his mind, which can be a dangerous weapon to destroy the dreams of others in the society where he is allowed to explore its corruption. He pauses and retraces his steps. Our silence towards corruption is us permitting it to continue. It takes just one eagle to scatter the peaceful gathering of chicks and then we might not have the gathering of chickens later. We should love more than we pity ourselves. God commanded us to love our neighbour. One of the ways we can love our neighbours is by correcting or advising them whenever we see them doing wrong. Pity is what we express when we see woe betide them if they refuse to heed. When a soul is saved, many are favoured, but when a soul is killed, dreams are altered, one of which might be that of a great author who was meant to impact generations, or to be a great blessing to specific people, or another voice for the voiceless. These are the effects of corruption at its peak.",
        "Retracing to his seat, he adds: When I see a soul laid without his breath, I don't just cry for that one soul. I cry when I think of many other souls whose dreams might remain unrealised just because of the loss of just that one soul. This is how important every soul around us is and the call for our support to contribute to their growth. His speech is followed by applause from Nagoma. Ade, you are great and we are grateful for that, he concludes.",
        "Inspired, Ade stands: It's my pleasure, ma. If I had not done what I did, my conscience would inflict on me a psychological wound that might take years to heal. It was an inexplicable moment that life placed on my path and that was the most I could do to make the best of it. And like Barrister Jide just said, I did not just do it for you, ma, but to save a great blessing which many other souls might need for their liberation. I am grateful, ma.",
        "Mrs Bunmi asks Ade to tell them about himself: Ade, if you don't mind, could you please tell us about yourself? Ade is uneasy — where should he begin, and how should he present the part where Jerry scared him away with a gun, or his uncle Uncle Deji who, because of his temper, cut the fragile bond of family? He begins: My story started like an interesting book interrupted by trials. My life became seemingly mysterious a few months after I lost my father. I became subjected to trials and struggles that challenged my faith. My hope seemed to crumble as my dream of becoming one of the best ophthalmologists seemed to have become a mere plan on a piece of paper without life. Tears flow. Mrs Bunmi stops him, comes over and embraces him: It's okay, Ade. Please stop. … I am sorry, please. Nagoma told me everything. I just wanted to hear from you again. I am sorry. Nagoma also embraces him: You are part of our family, Ade. We love you.",
        "Barrister Jide says: The stories of the great men of history began with struggles. But in the end, it proves that the outcome is worth the prices paid. I believe you are a rising legend, Ade. Mrs Bunmi says: I believe everything happens for a purpose, and in the fact that nothing here happened by coincidence. The inspiring stories of the great men of history have pains in them. You are a rising hero, Ade. I strongly believe this and if you don't mind, Ade, I would love to adopt you as my son. Ade's tears increase. Nagoma gestures, encouraging him to walk up to her. She embraces him in a warm hug. Yes! Nagoma exclaims — the s sounding like a t again. John Lennon's words echo in Ade's ears: Everything will be okay in the end, and if it is not yet okay, it is not the end.",
        "The meeting concludes with the start of the legal process of adoption, capturing the autographs of Ade, Nagoma and Mrs Bunmi. I became part of the beautiful family. Immediately after the meeting, Mrs Bunmi puts a call through, a list of recommended books is obtained, and a week later Ade engages in classes preparing his renewed academic pursuit. I saw my dreams come alive again. A few months later, he is admitted into one of the best universities in Nigeria to study medicine and surgery. His dream was not just revised with Mrs Bunmi; it also became fully achieved.",
        "After graduation, followed by induction into the medical field, Ade goes ahead, as agreed with his new mother, to further his studies until he becomes a competent licensed ophthalmologist. After a few years of work experience, he founds a private hospital, which later becomes one of the subsidiaries of a large healthcare group in which he holds a significant shareholding. Being a member of Mrs Bunmi Akintunde's family put a full stop to my struggles. A new chapter opened for the start of a new story about me.",
      ],
    },
    {
      number: 9,
      title: "The Four Letters of 'Love'",
      paragraphs: [
        "The title is the four letters L-O-V-E. There are no letters in this chapter — no young man writing to Ade, and no letter received or written.",
        "On a cool Saturday morning, Ade, his new mother Mrs Bunmi, and Mr Nagoma set out on a special trip — to visit a prison, and extend love and care to the prisoners. They are still celebrating their latest achievement, a newly completed hospital, founded to serve as a beacon of hope for people with visual impairments. Before leaving, Mrs Bunmi gazes at a golden-framed picture of herself and Ade taken at his graduation as a medical doctor, and says the beauty of life is in a well-fulfilled purpose. Mr Nagoma, now fifty, with salt-and-pepper hair, insists on driving, joking that if he stops driving his muscles will relax and his body will begin to reveal his age.",
        "On the drive, Mrs Bunmi asks Ade when he will get married — the usual question, in other words: Ade, when will you make me a grandmother? It opens a long conversation about marriage, love and singlehood. Mrs Bunmi teaches that marriage is a lifetime course, unlike a four-year university course, and that love is not the sole determinant of marriage. Her analogy: a man who loves oranges but buys a seed that produces apples — watering it with love can never change the apple into an orange, because the fruit represents the other essential qualities. She adds: love all your neighbours but don't marry all your neighbours — you can water all the flowers in a garden, but only the one that can fit into the specific vase in your room will have it. Ade tells of a man in a podcast who said: I married myself and gave birth to myself — he wrote down the qualities he wanted in a wife and a mother for his children, then practised those qualities himself first.",
        "They stop at a supermarket to buy gift items for the prisoners. A circular template dangling from the ceiling bears words attributed to Steve Jobs, the co-founder of Apple: Eat your food like medicine, so you don't eat medicines as food. Ade recalls a Yoruba adage: I/we pound yam in a leaf and cook soup in a nutshell, those that will get filled will certainly do.",
        "On the road again, Ade confesses that he once had a girlfriend in secondary school, in SS3. He and his friends sat in the topmost corridor commenting on passers-by; a very beautiful fair-complexion girl passed with three other girls; a friend went downstairs and returned with her contact information on a sheet of paper. Ade approached her the next day to prove his bravery; she accepted, but the relationship did not last up to a month — they received their results three days later, and all went on vacation. After a few weeks of secrecy he opened up to a mentor, who discouraged him and challenged him to end the relationship. Mrs Bunmi calls this environmental influence — not limited to friends, but everyone around us — and speaks of The Formative Phase, the tender age when we are most influenced. She quotes: You look like what you eat, and Show me your friend and I will tell you who you are. Mr Nagoma, the assistant lecturer behind the steering wheel, adds: Initial exposure. Mrs Bunmi's late father told her: Don't be brought down by temptation, learn to be strengthened by them. As long as you walk along the path less tread by many, distractions will come. The strength you develop through the fight might be what you need to earn the brighter future you desire.",
        "At a red traffic light, a young boy hawking oranges calls out: Buy my orange, it contains vitamin C, for easy digestion. Ade buys some, impressed by his intelligence — it reminds him of his early years at Mrs Deji's house. Then Ade notices a young lady with a bowl of drinks on her head who looks so much like Similoluwa. She approaches the car: Buy cold drinks for your refreshment. Refresh yourself. Buy some cold drink. She recognises him: Brother Ade! — dropping the bowl of drinks onto the floor. It's me, Simi. Ade embraces her warmly — my dear cousin sister. He introduces Simi to Mrs Bunmi and Nagoma, and tells them how much she contributed to his growth. Mrs Bunmi invites her into the car: Would you like to join us on our visit to the prison? Simi nods: I don't mind, ma. The traffic light turns yellow, ready to go. The chapter ends — the prison visit itself is Chapter 10.",
        "Mrs Bunmi's giving principle: We don't need to have excess before we can practice the art of giving, as our craving tends to increase, the more we accumulate. The mind from which every gift is presented is what matters; it speaks more than the gift itself, and it is the real value behind every gift. However, reaching out to someone is a way of making them aware of their importance. As little as the common question, How are you? when presented in love, can make one believe more in the importance of their existence and serve as a way of telling them that they have not been forgotten.",
        "Mrs Bunmi's other teachings in the chapter: The beauty of life is not just in the clouds that beautify the atmosphere, nor in the beautiful grasses on the earth's lithosphere. The beauty of life is in a well-fulfilled purpose. Marriage is a lifetime course, unlike your four-year course in the university. One can change course... but when it comes to marriage, even when one acquires the wealth of his desire, marrying the wrong person can make the peace of satisfaction in it crumble. Love is beyond emotions, though many see it as such. It is to be chosen and practised. Emotion does not last, and most emotional feelings that led to an unhappy marriage were actually pity, ignorantly interpreted as love. An undisciplined person can be loved, but love cannot change the act of indiscipline in such a person if he won't change by himself, just as the water would not change the fruit, even when poured in excess.",
        "The podcast man: I married myself and gave birth to myself. He imagined the positive habits he wanted his children to exhibit — disciplined, God-fearing — wrote them on paper, looked for those habits in any woman he admired, analysed himself to see if he had those traits, and then immediately began to practise them.",
        "The seating in the car: Ade sits in the front seat next to Nagoma, who drives; Mrs Bunmi sits right behind Ade. Ade calls Mrs Bunmi My best coach; Nagoma calls her My own great mentor. Mrs Bunmi says: We may not really appreciate what we have until we lose them... The best thing is to heal from the past, embrace the present, and prepare for the future. Nagoma drinks a carbonated drink, letting the gas escape so there is no burning sensation on his chest.",
      ],
    },
    {
      number: 10,
      title: "The Cost of Freedom",
      paragraphs: [
        "After a few hours' drive, Ade, Mrs Bunmi, Nagoma and Simi arrive at the prison yard — a large black gate, heavy and imposing, along a tall fence. The car is carefully checked at the checkpoint, and an officer directs them to park in a secluded area. Two wardens welcome them warmly: both in black uniforms, with neatly trimmed beards, both middle-aged, one dark, one fair. The fair officer asks for identification — Nagoma gives his driver's license, Ade his professional ID card. After scrutinising them, they sign waivers, and the fair officer introduces himself: I am Officer Otche and my colleague is... — Officer Duke, the other adds. I will be guiding you throughout your visit. Officer Duke warns that videos and pictures are not allowed, leads them through a metal detector, and has the gift items scanned; all tins and cans are removed — they could be used as weapons by inmates to injure one another.",
        "The first cell room holds four young men in light blue shorts and shirts, two of them with shirts tied around their heads, behind a metal barrier with tiny openings. Ade introduces himself as Dr Ade and his family — my mum, my uncle, Mr Nagoma, and my younger sister. The four introduce themselves: Tope, a towering figure with a gentle smile; Jimmy, the quiet one; Emeka, with a great sense of humour; and Bayo, reserved, with a strong sense of introspection. Mrs Bunmi notices a piece of paper on the floor — Jimmy's artwork, Home Away from Home, a padlock tilted to one side, a key inserted, looking as if he had just unlocked the padlock and it was about to fall off the letters. Jimmy, the number one artist, drew it on the day he was reminded he would be leaving there next, very soon. Officer Duke says Jimmy was convicted of drug trafficking — cocaine possession with intent to distribute — and sentenced to fifteen years.",
        "All four have plans: Tope is skilled in fashion design and intends to start a fashion design company with his family's support; Emeka and Bayo have discussed new business plans; Jimmy plans to create compelling artwork for companies and institutions. Ade spends more time with Jimmy, who confesses his struggle with addiction — he falls back after a few days of trying, and shamefully a little drug is still smuggled in for him. Ade teaches the central lesson: You don't fight habit, you change habit. Addiction sits in the mind, not in the eyes or hands; every time Jimmy says I don't want cocaine anymore, his brain processes the word cocaine and stimulates the urge. Instead he should name a positive habit — exercise, which also produces dopamine — and say I want to do more exercise, exercising at the same time he would have used cocaine. He should write down the negative effects and replace them with positive ones — I don't want to suffer from chronic health disease becomes I want to improve my overall health by engaging in regular exercise; I don't want to experience hallucination; I don't want to lose touch with reality becomes I want to enhance my mental health and mental clarity by engaging in exercise — then tear up the negative list, keep and revise the positive list daily, and read it aloud. Ade shares his own example: he replaced watching non-educational movies with a commitment to reading more books. As Ade leaves, Jimmy calls out: And I don't want to lose the trust and respect of my family and friends — and Ade answers: Replace that with... I want to inspire others with my fitness journey.",
        "Walking to catch up, Ade reflects that behind the rails are not just souls but vast dreams being deprived of time to explore — great books yet to be published, songs yet to be produced and voices yet to be heard, great inspirational movies that could impact generations whose actors are still held captive. He asks himself: And when I get out there, what message do I send to the people? An inmate nearby answers, quoting Mahatma Gandhi: Freedom is never dear at any price. It is the breath of life.",
        "He catches up with his mum, Nagoma and Simi in a different wing — a special holding centre for high-risk profiles, where they are not to spend more than ten minutes. In the last cell is a towering man with an unkempt afro, his bare back bearing healing wounds and scars, his left leg damaged by bullets — tattered skin with circular scars and sutures from surgery to remove the bullets. Officer Duke murmurs that the other gang members died on arrival at the hospital; he does not talk to anyone except his lawyer; he is to face trial next Monday. Ade asks if he can still walk; the man struggles to stand, supporting his left leg with his left hand below the knee, manages to stand on his right leg, and spins around. What! Ade freezes. The man mutters: Ade. Tears well up. It is Jerry — Ade's old friend. I failed my generation, Jerry confesses. I have killed my potential, all for the sake of my greed... You told me... you did. Officer Duke announces that the visitation time is up. I wish I had listened! Jerry cries; his leg slips off his hand, and he falls hard to the ground, groaning loudly. Ade stretches his hands through the tiny gaps in the barriers but cannot help. Simi is already crying; she hands the last gift items to the officer, who throws them into Jerry's cell, where they scatter on the floor. As they walk away, Jerry's voice echoes once more: Had I known!",
      ],
    },
    {
      number: 11,
      title: "Collision",
      paragraphs: [
        "Simi takes Ade to their new home. In tears she tells him her mother Mrs Deji has been suffering from retinal detachment. She had a complicated surgery for Endophthalmitis, and the doctor was so careless that she caused detachment in both eyes. It is almost a month since she lost her vision, and it has gotten worse over the past few months because they could not afford the fee for a second surgery; the doctor said she is less likely to see again because of the delay. The condition has drained the family financially: the firm is kept afloat by loans, and the management at the drink business has left her bankrupt — she was duped. At the bedside, sixty-two-year-old Mrs Deji lies in a deep sleep, the blanket soaked with Simi's tears. Simi adds that her dad, Uncle Deji, is now struggling with addiction and must have gone to the streets by now; David is out of the country on a scholarship, and they have not heard from him since — no calls, not even a text.",
        "Ade explains the condition in his narration: Endophthalmitis is a serious, potentially sight-threatening eye condition caused by infection, affecting the vitreous — the gel-like substance inside the eye — the retina, and in some cases both; untreated or improperly treated, it can lead to permanent vision loss. Before the first surgery, the doctor told the family there was a sixty percent chance of regaining full vision, and a forty percent chance she would not. She could see for a while, though blurry; later there was gradual swelling and floaters, which they thought were normal post-operative reactions, but after a few weeks she lost vision in both eyes. The family accepted it as the unfavourable forty percent, until they saw the doctor again and learned of the retinal detachment in both eyes; the doctor said it was irreversible due to the delay in seeking treatment.",
        "Ade, an ophthalmologist, refuses to accept the verdict: I became an ophthalmologist for a reason — one of them being to find possibilities where others see impossibilities. He conducts a B-scan ultrasound test, which reveals complete retinal detachment in both eyes — the retina visibly separated from the underlying pigment. The previous surgery had removed the vitreous fluid but inadvertently contributed to the detachment. He tells Simi in his office: Mum will see again. Simi falls to her knees: Bro Ade, please forgive us all. Please heal my mum of her condition. I will appreciate every step you take to help my mum see again, please. Ade embraces her: Simi, your mum is my mum, just as your dad is. He asks her to keep it a secret throughout the surgery.",
        "A few days before the surgery, Ade gathers a team of experts in the doctor's lounge and outlines the strategy: Our patient is a 62-year-old woman presenting with a complex retinal detachment caused by complications from a previous surgery for Endophthalmitis... We are looking at a 30% chance of vision restoration. The team: Dr Eze, an ophthalmologist, sat to his left; next to him Dr Ahmad, an anesthesiologist, scribbling notes; across from them Dr Amaka, a renowned retina specialist, and Dr John Kayode, a surgical nurse practitioner. They plan deliberate strategies — the scleral buckling technique, vitreous removal, membrane peeling, gas tamponade selection, and contingency planning for potential complications. Dr Eze conducts thorough patient education and obtains consent, while Ade stays in touch with Simi and keeps engagement with the family to a minimum; the family believes Dr Eze is an angel sent to them — as Simi later tells him.",
        "On the day, Mrs Deji is wheeled into the operating room at Ade's hospital; Simi and Uncle Deji wait, hope and pray in a room Ade arranged. The surgery takes longer than expected — an extra hour beyond the four-hour plan, five hours in total — and every expert brings their expertise: Dr Eze expertly manages the ocular health, Dr Ahmad ensures the anaesthesia is tailored to her needs, and the rest, including a team of skilled nurses, are propelled by collective energy and a desire to succeed. Finally the surgery is complete: they have successfully re-attached the retina and prevented complications. Ade asks aloud: What's next? The nurse anaesthetist calls Mrs Deji's name, and she does not respond — she is still under anaesthesia — and the orderlies wheel her to the recovery room. Hours later the recovery room reports she is talking, relieved from anaesthesia, her vital signs stable — but still no evidence of light perception. Ade joins the team in the recovery room with two other doctors and two nurses; her skin is slightly swollen around the eyes, with no tension or discomfort.",
        "In the corridor, Simi rushes to the stretcher and kneels beside her mother in tears. Ade is overcome by memories of his father's death and the story his father told about how his mother passed away shortly after giving birth to him. Then Mrs Deji wraps her hand around Simi: Simi, my daughter. I'm better. Dr Eze has been good at what he does. Simi jumps with joy: She called my name again! In the ward, Uncle Deji stands behind the other relatives, his eyes meeting Ade's. Ade? he whispers. He walks up, shame etched on his face, his eyes swollen with tears; Ade pulls him into a hug, and in that embrace Ade feels our family bond come alive again. Simi has told her dad everything about Ade and the plan they thought they kept secret — but she has not told her mum yet. Then Simi squeals: Mom can see! Brother Ade, mom said she saw blurry. Uncle Deji rushes to the bedside in disbelief; the relatives exclaim Wow! and Thanks be to God! Ade and Dr Eze share a deep hug. We had done our best, but above all, we had expected God's blessing, and there it was. That marked the beginning of Mrs Deji's visual recovery.",
        "Over the following month she gradually begins to see clearly. Ade moves closer; her gaze shifts, her pupils constrict in response to light, and a smile spreads across her lips — then her expression changes, her eyes widen. Brother Ade? she says, confused and longing. A heavy silence falls over the ward. Is that you, Ade? Simi steps forward: Yes, Mom, Brother Ade was your surgeon. Mrs Deji raises her arm, her hand accidentally brushing Ade's lab coat; he grabs it. She whispers: I thought I would never see you again. Then: I'm sorry, Ade, I've caused you pain — her voice trembling, coughing mid-sentence. Ade kneels beside the bed and grips her hand tightly: You didn't offend me. You acted according to your perspective. Maybe, if you knew better, you would have done better. Thank you for the pain. They were your contributions to my growth. He continues: Thank God for this chance. It's a blessing for you — a second chance to correct your mistakes and treat people not for who they are at the moment, but with genuine kindness. And to remember that you never know the future they carry within their little frame.",
        "Mrs Bunmi and Nagoma soon arrive. Ade expresses his deep gratitude to his new mother. Nagoma places his hand on Ade's shoulder and whispers: Beyond your grades and other achievements, you have just achieved the greatest feat of all. Looking directly into his eyes: You brought hope back to the same home that severed the fragile bond of family that held you. Then he hugs him: I love you, Ade. You are a transgenerational blessing to humanity, and this generation is blessed to have you. As Ade turns away, his eyes meet Uncle Deji's, and tears held back start to fall. Mrs Deji calls: Ade. Uncle Deji's voice echoes: I wish I had helped!",
        "Back in his office, still lost in memory, a message pops up on Ade's phone — the sender is not named: Hi, Dr Ade. With a heart full of gratitude, I write to inform you that it's been a few weeks now. I've remained consistent in building my new habits. I am now a new person with a renewed sense of purpose. I feel blessed that our paths crossed. Your impact will bless my generation. Thank you. A faint smile spreads across Ade's face. He stares at the ceiling and eventually drifts off into a nap. The book ends there. Its last line is: A faint smile spread across my face. I stared at the ceiling and eventually drifted off into a nap. Ade's biological mother passed away shortly after giving birth to him — his father told him that story.",
      ],
    },
  ] as StoryChapter[],
  characters: [
    {
      name: "Ade Deji",
      role: "Narrator and hero",
      detail:
        "About seventeen, brilliant — eight A grades and one B in WAEC — who dreams of becoming an ophthalmologist. His father dies, his aunt throws him out on a false cocaine accusation, he refuses an armed robber's offer, and he rises to become a licensed ophthalmologist who founds a hospital and operates on the woman who once threw him out.",
    },
    {
      name: "Ade's father",
      role: "Ade's late father",
      detail:
        "A man in his early fifties, greying hair, dark complexion, tall, who worked as a secretary. He dies of asphyxia caused by a laryngospasm-induced airway obstruction, after a seizure at the wheel on the way to the zoo. He was not poor and not rich: he rented a house and owned a car. He promised he would sell his car and trek so that Ade could drive safely on the path to achieving his dreams.",
    },
    {
      name: "Ade's mother",
      role: "Ade's late mother",
      detail:
        "An orphan raised in an orphanage home, who died shortly after giving birth to Ade. His father met her at the orphanage when she returned there to spend one of her university breaks.",
    },
    {
      name: "Uncle Deji (Mr Deji)",
      role: "Ade's uncle, his father's only sibling",
      detail:
        "A businessman with a small profile who travels often, including about nine months abroad for a business deal. He loves Ade and takes him in, but his temper and his absence leave Ade at his wife's mercy. By the final chapter he is struggling with addiction and has gone to the streets.",
    },
    {
      name: "Mrs Deji (Deji Molara)",
      role: "Uncle Deji's wife, Ade's aunt",
      detail:
        "An Executive Officer who earns more than her husband, from her profession and her wholesale drinks business. She cheats Ade out of his thirty-thousand-naira pay with forty-six thousand naira of foodstuffs, makes him a street hawker, plants cocaine in his bag and throws him out. At sixty-two she is blind from retinal detachment after a botched Endophthalmitis surgery, and Ade operates on her and forgives her.",
    },
    {
      name: "Simi (Similoluwa)",
      role: "Ade's cousin sister",
      detail:
        "Eleven, just completed JSS2, a young fair chubby girl, nice and accommodating. She keeps Ade's dream alive with a Medicine book every Friday, hides his letter under her father's pillow, and introduces him to Mr Fredrick. Years later she is selling cold drinks on the street when Ade finds her again, and she joins the prison visit.",
    },
    {
      name: "David",
      role: "Ade's cousin",
      detail:
        "About fifteen, always hostile and unaccommodating to Ade. He has just gained admission to university, identifies the white substance as cocaine, and by the final chapter is out of the country on a scholarship, with no calls, not even a text.",
    },
    {
      name: "Jerry",
      role: "Ade's secondary school friend, later an armed robber",
      detail:
        "Oval-shaped face, golden-brown complexion, brown eyes and thick lashes. In school he feared the talent hunt and always came first in throwing the javelin. He becomes an armed robber — strategic robbery, though considerably — offers Ade a place in his gang, and holds a gun to his head when Ade refuses. In the final chapters he is in the prison's high-risk wing, his left leg damaged by bullets, his gang members dead, facing trial next Monday.",
    },
    {
      name: "Mr Fredrick (Fredrick Induibuisi)",
      role: "Simi's school counsellor and Ade's mentor",
      detail:
        "An Igbo man who gives Ade books through Simi, coaches him on time management and SMART goals, tells him the hunter and the wolf story, and gives him the small Nokia phone with a memory card. His wife lives abroad and he has two children. He buys from Ade every three days so Ade can rest and read.",
    },
    {
      name: "Margret",
      role: "Mr Fredrick's maid",
      detail:
        "She welcomes Ade politely at Fredrick's house, seats him on the sofa, and takes the bowl of drinks he brought to the kitchen.",
    },
    {
      name: "Mr Gideon",
      role: "Ade's graphic design boss",
      detail:
        "Open and welcoming, he leads a team of seven including Ade, rarely ignores any question however trivial, warns Ade he is pouring water into a tightly knitted basket without a laptop, and adds the remaining six thousand naira towards Ade's fifty-thousand-naira laptop.",
    },
    {
      name: "Amaka",
      role: "Graphic design trainee",
      detail:
        "A like-minded trainee who chose graphic design out of love while waiting for admission to study Nursing — her real passion, a profession she chose to serve humanity. She brings her Nursing textbooks, and Ade reads Anatomy and medical-surgical nursing with her in their free time.",
    },
    {
      name: "Mr Moses",
      role: "Manager of Mrs Deji's wholesale drinks shop",
      detail:
        "He lets Ade take a pack of drinks to sell in pieces on the street after the shop closes at 7 p.m., pay back after sales, and keep the gain: If you will not disappoint, then that's fine by me.",
    },
    {
      name: "Nagoma Maikasua",
      role: "Mrs Bunmi's driver and Ade's helper",
      detail:
        "From Katsina State. Nagoma means tenth child in his culture, and Maikasua, his father's name, means a child born on market day. He owns about 1,500 chickens and a water factory, but works as Mrs Bunmi's driver — the one who rolls the steering — and takes over as gateman when the gateman leaves. He is thirty-six at the trial and fifty, with salt-and-pepper hair, at the prison visit. He pronounces the s in yes almost like a faint t.",
    },
    {
      name: "Mrs Bunmi Akintunde",
      role: "Hotel owner, Ade's adoptive mother",
      detail:
        "In her mid-forties, the largest shareholder and chairperson of the De-Classic Group, and owner of the hotel. She lost her husband twenty years after her marriage and has two children outside the country, one in the UK and one in Canada. Accused by Dominic of murdering Miss Clara, she is acquitted through Ade's evidence, adopts Ade, and sends him to medical school.",
    },
    {
      name: "Dominic Otche",
      role: "The complainant, called the smart killer",
      detail:
        "A tall, huge, light-complexioned member of the De-Classic Group. Ade overhears him at the hotel gate saying he has perfected his part and they have all gotten their pay. He poisoned Miss Clara and accused Mrs Bunmi of the murder to increase his shares and gain a larger portion of the contract just won.",
    },
    {
      name: "Miss Clara (Mrs Clara)",
      role: "Deceased member of the De-Classic Group",
      detail:
        "A business partner of Mrs Bunmi and Dominic. She died of poisoning after a drink at the meeting to celebrate the contract worth millions of dollars. The book calls her Mrs Clara in the trial chapter and Miss Clara in the thanksgiving chapter.",
    },
    {
      name: "Miss Zani",
      role: "Room service staff",
      detail:
        "She offered to help with the drinks on the day of the incident and was declined by Mrs Bunmi. She testifies for the prosecution, and Nagoma calls her a betrayal.",
    },
    {
      name: "Barrister Tony Otche",
      role: "Prosecution counsel",
      detail:
        "He appears for the prosecution, asks Mrs Bunmi close-ended questions, and calls Miss Zani to the stand.",
    },
    {
      name: "Barrister Jide Bode",
      role: "Defence counsel",
      detail:
        "He appears for the defendant, Mrs Bunmi Akintunde, objects to the close-ended questions, and speaks at the thanksgiving meeting about fighting corruption and correcting bad characters rather than fighting bad people.",
    },
    {
      name: "The judge",
      role: "Trial judge",
      detail:
        "A female judge in a black robe, with a long curly judicial wig covering her ears and most of her neck, exposing a little grey hair on each side. Her confidence commands attention, and her gavel marks the end of the trial.",
    },
    {
      name: "Dr Eze",
      role: "Ophthalmologist on the surgery team",
      detail:
        "He sits to Ade's left in the doctor's lounge, manages the ocular health during the five-hour surgery, conducts the patient education and obtains consent, and the family believes he is an angel sent to them.",
    },
    {
      name: "Dr Ahmad",
      role: "Anesthesiologist on the surgery team",
      detail:
        "He scribbles notes in the doctor's lounge and ensures the anaesthesia is tailored to Mrs Deji's needs during the surgery.",
    },
    {
      name: "Dr Amaka",
      role: "Renowned retina specialist on the surgery team",
      detail:
        "She sits across from Ade in the doctor's lounge as part of the team that re-attaches Mrs Deji's retina.",
    },
    {
      name: "Dr John Kayode",
      role: "Surgical nurse practitioner on the surgery team",
      detail:
        "He is part of the team Ade gathers in the doctor's lounge to plan the retinal detachment surgery.",
    },
    {
      name: "Officer Otche",
      role: "Prison warden, fair-complexioned",
      detail:
        "He checks the visitors' identification, guides them through the visit, and warns that videos and pictures are not allowed.",
    },
    {
      name: "Officer Duke",
      role: "Prison warden, dark-complexioned",
      detail:
        "He leads the visitors through the metal detector, has the gift items scanned, removes the tins and cans, and tells them Jimmy was convicted of drug trafficking.",
    },
    {
      name: "Tope",
      role: "Prisoner",
      detail:
        "A towering figure with a gentle smile, skilled in fashion design, who intends to start a fashion design company with his family's support after release.",
    },
    {
      name: "Jimmy",
      role: "Prisoner, the number one artist",
      detail:
        "The quiet one, who drew Home Away from Home, a padlock tilted to one side with a key inserted. He was convicted of drug trafficking — cocaine possession with intent to distribute — and sentenced to fifteen years. He struggles with addiction and learns from Ade that you don't fight habit, you change habit.",
    },
    {
      name: "Emeka",
      role: "Prisoner",
      detail:
        "He has a great sense of humour and has discussed new business plans with Bayo.",
    },
    {
      name: "Bayo",
      role: "Prisoner",
      detail:
        "Reserved, with a strong sense of introspection, he has discussed new business plans with Emeka.",
    },
    {
      name: "The akara vendor",
      role: "Food vendor at the hotel gate",
      detail:
        "A middle-aged woman who walks in balancing a tray of freshly fried akara on her head. She serves Nagoma his usual — five pieces of akara inside a loaf of bread, a local burger — and gives Ade the same.",
    },
  ] as StoryPerson[],
  themes: [
    {
      title: "Resilience and determination",
      text: "Ade's story is built on reasons greater than reality: the hunter who killed the wolf because his reasons were bigger than his pain, the drop of water that fills a tank, and Ade himself, who keeps his dream alive through bereavement, cheating, eviction and the streets. Those who tell their stories with their wounds are still trapped by it; those who inspire the world tell their story with their scars.",
    },
    {
      title: "The power of education and discipline",
      text: "Time is the greatest asset, and discipline beats brilliance: Fredrick's sticky-note agenda, SMART goals, one minute utilized is better than hours one cannot account for, and motivation only gets you started. Ade's father teaches that failure questions our determination, and that true success is how much of your potential you unlock.",
    },
    {
      title: "Kindness, mentorship and gratitude",
      text: "Fredrick, Nagoma and Mrs Bunmi each lift Ade at the moment he needs them, and Ade repays them — saving Mrs Bunmi, then operating on Mrs Deji. We are like books that shouldn't be judged by their covers, and we don't need to have excess before we can practice the art of giving.",
    },
    {
      title: "Betrayal and forgiveness",
      text: "Mrs Deji betrays Ade's trust, Jerry betrays his own potential, Dominic betrays his partners, and Zani betrays her employer. Against all of it, Ade forgives: Thank you for the pain. They were your contributions to my growth. Forgiveness is the novel's final act, not its first.",
    },
    {
      title: "Justice and truth",
      text: "The trial turns on a muffled recording and a boy's courage to take the stand. Barrister Jide teaches that our silence towards corruption is us permitting it to continue, and that we fight a bad person's mind, not the person. Truth restores Mrs Bunmi's life and reputation.",
    },
    {
      title: "Love and family",
      text: "Love is the four letters of the title: Mrs Bunmi adopts Ade and makes him part of the beautiful family, Nagoma becomes a brother, and Simi stays a sister. Marriage is a lifetime course, love is beyond emotions and must be chosen and practised, and you can love all your neighbours but not marry all your neighbours.",
    },
    {
      title: "Habit and change",
      text: "You don't fight habit, you change habit. Jimmy learns to replace the word cocaine with exercise and the negative list with a positive one, while Jerry, who refused to change, ends in the high-risk wing saying Had I known! Freedom is never dear at any price — it is the breath of life.",
    },
    {
      title: "Purpose and destiny",
      text: "Some things don't happen by coincidence. The orphanage where Ade's mother was raised becomes the purpose after the process of his eviction; the night at the hotel gate becomes the evidence that frees Mrs Bunmi; and the boy thrown out becomes a transgenerational blessing to humanity.",
    },
  ] as StoryTheme[],
};

/** Every word of the retelling, for tests that check the practice
 * questions against it: each question's fact must be findable here. */
export function woundsStoryFullText(): string {
  return [
    WOUNDS_STORY.title,
    WOUNDS_STORY.author,
    ...WOUNDS_STORY.intro,
    ...WOUNDS_STORY.chapters.flatMap((c) => [c.title, ...c.paragraphs]),
    ...WOUNDS_STORY.characters.flatMap((p) => [p.name, p.role, p.detail]),
    ...WOUNDS_STORY.themes.flatMap((t) => [t.title, t.text]),
  ].join("\n");
}

/** Word count of the retelling (intro + chapters + characters +
 * themes), for reporting how substantial the story page is. */
export function woundsStoryWordCount(): number {
  return woundsStoryFullText()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}
