"""Local audio I/O. Playback is owned by the requesting browser."""
import array
import re
import threading
import time
from adapters import haas, pcm, irodori, japanese_reading
from adapters.reading_engine import engine
from .config import MODELS, ASR, TTS, VOICES


_DIGITS=str.maketrans("一二三四五六七八九","123456789")


def _spoken_product(recognizer, audio, text):
    """A two-digit result is not evidence of a multiplication sign.

    Only repair when separate audio windows retain a spoken operator and
    the same second operand. Never infer it simply from two digits.
    """
    lead=r"(?:(?:(?:ちょっと)?待って|いや|いえ|じゃあ|では|それなら|やっぱり|えっと|訂正|まず|先に|その前に|最後に|今度は|ついでに|続けて)[、,。 ]*){0,4}"
    end=r"(?:(?:は|って)(?:いくつ|何)?(?:ですか)?|の(?:答え|結果)(?:だけ)?(?:を)?(?:教えて|言って|お願い)(?:ください)?)[?？。!]*"
    match = re.fullmatch(rf"({lead})([1-9])(\d)({end})",text.translate(_DIGITS))
    if not match or len(audio.data)>audio.rate*6:
        return text
    rate=audio.rate
    frame=rate//100
    active=[i for i in range(0,len(audio.data)-frame+1,frame)
            if sum(v*v for v in audio.data[i:i+frame])>frame*.009**2]
    if not active:
        return text
    start=active[0]
    fallback=None
    # A previous stop command may already have consumed the first breath.
    # A single short adverb then starts the new recording, often joined to the
    # operands. Keep it for the second set of offsets below.
    if match[1]:
        # Skip the interjection only when there really is a gap.
        # Multiple lead-ins may each have a pause. Look just before the
        # operands, retaining enough speech to hear the operator as well.
        fallback=start if re.fullmatch(r'(?:先に|まず|その前に|最後に|今度は|ついでに|続けて)[、,。 ]*',match[1]) else None
        # With one short introduction, a later silence may separate the
        # expression from “の答えを教えて”. Don't jump over the expression.
        boundaries=zip(active,active[1:]) if fallback is not None else reversed(list(zip(active,active[1:])))
        start=next((b for a,b in boundaries if b-a>=.16*rate and active[-1]-b>=.75*rate),fallback)
        if start is None:
            return text
    if active[-1]-start<rate*.75:
        return text
    votes=0
    # A spoken adverb like 先に may share the last breath with the numbers.
    # Only try the longer offsets for this case and require the same operator
    # in two distinct decodes, exactly as for a bare short question.
    delays=(.35,.41,.28,.33,.37)
    if start==active[0] and re.search(r'先に|まず|その前に|最後に|今度は|ついでに|続けて',match[1]) and active[-1]-start>=1.6*rate:
        delays=(.35,.41,.78,.83,.73)
    # With an isolated lead, use the last two attempts around the only
    # surviving onset rather than adding full ASR calls for every number.
    isolate=bool(match[1] and start!=active[0] and fallback is not None)
    # After a detected pause a fresh numeral has a well-defined onset.
    # Offsets aligned to complete frames give more stable suffixes after
    # Web Audio resampling. Stay inside the five-decode limit.
    delays=[.36,.40,.28,.30,.38] if isolate else list(delays)
    for i,delay in enumerate(delays):
        if i==3 and not votes and (not match[1] or isolate):
            break
        tail=audio.data[start+round(delay*rate):active[-1]+frame]
        window=pcm.Mono(array.array('f',[0])*round(rate*.15)+tail+array.array('f',[0])*round(rate*.2),rate)
        suffix=recognizer.run(window,"verbatim","").translate(_DIGITS)
        if re.fullmatch(r"(?:かける|掛ける|×)"+match[3]+r"(?:"+end+r"|[?？。!]*)",suffix):
            votes+=1
            if isolate and votes==1 and i<3:
                if i==1:delays[3:]=[.37,.46]
                if i==2:delays[3:]=[.23,.33]
            if votes>=2:
                return (match[1] or "")+match[2]+"かける"+match[3]+match[4]
    return text


_NUMERIC_KANA={i:i-0x60 for i in range(ord("ァ"),ord("ヶ")+1)}
_SPOKEN_DIGITS={"いち":"1","に":"2","さん":"3","よん":"4","ご":"5","ごー":"5",
                "ろく":"6","なな":"7","はち":"8","きゅう":"9","きゅー":"9"}


def _repeated_operands(recognizer, audio, text):
    """Recover an audible change of operator across a spoken self-correction.

    Only consider a repeated *identical* numeral where the transcript says
    it was changed. A pause must separate clauses. Each inserted operator
    needs agreement from two shifted windows on the operator and operands.
    In a direct request for a result the withdrawn clause need not be fixed.
    """
    if len(audio.data)>9*audio.rate or len(text)>96:return text
    symbols={'たす':'たす','足す':'たす','プラス':'たす','ぷらす':'たす','+':'たす','かける':'かける',
             '掛ける':'かける','×':'かける','ひく':'ひく','引く':'ひく','-':'ひく','マイナス':'ひく','まいなす':'ひく',
             'わる':'わる','割る':'わる','÷':'わる'}
    ops="|".join(map(re.escape,symbols))
    numbers=_DIGITS
    # Sometimes ASR retained only the first operator, or wrote the second
    # number in kanji. A clearly spoken replacement already present is final.
    # A single leftover mora in a numerical request can mark a lost
    # operator. It never supplies that operator without acoustic evidence.
    numeric=text.translate(numbers)
    # Kana spellings of a single digit and a spoken sign may survive only
    # on the withdrawn side. 「割」 on its own may be a rate, so it still
    # needs independent confirmation from the original audio below.
    kana="|".join(_SPOKEN_DIGITS)
    intro=re.match(rf"({kana}|[1-9])({ops}|割)({kana}|[1-9])(?=[、,]?(?:じゃな|ではな|でなく))",numeric.translate(_NUMERIC_KANA))
    if intro:
        a,b=(_SPOKEN_DIGITS.get(t,t) for t in (intro[1],intro[3]))
        numeric=a+('' if intro[2]=='割' else intro[2])+b+numeric[intro.end():]
    fragment=re.fullmatch(r"(.+(?:じゃなくて|ではなくて|でなく)[。、, ]*)([1-9])く([1-9])(の(?:答え|結果).*)",numeric)
    if fragment:numeric=''.join(fragment.groups())
    # A suspected collapsed zero must match the *same* digit pair.
    # Only a direct arithmetic question may disambiguate a final zero.
    hundred=re.fullmatch(rf"([1-9](?:{ops})?[1-9][、,]?(?:じゃなくて|ではなくて|でなく)[。、, ]*)([1-9])(?:0|百)([1-9])(の(?:答え|結果).*)",numeric)
    if hundred:numeric=''.join(hundred.groups())
    else:
        hundred=re.fullmatch(r"()([1-9])(?:0|百)([1-9])([、,]?(?:じゃなくて|ではなくて|じゃないよ|じゃない|ではない|でなく).*)",numeric)
        if hundred:numeric=''.join(hundred.groups())
    # In the middle of a number, 足 may be a dropped す. Keep it a
    # candidate only. Recognition must confirm it independently.
    short_plus=re.fullmatch(r"(\d{2}[、,]?(?:じゃなくて|ではなくて|じゃないよ|じゃない|ではない|でなく)[。、, ]*)([1-9])足([1-9])((?:だよ|です|ね)[。!！?？]*)",numeric)
    if short_plus:numeric=''.join(short_plus.groups())
    # Preserve a clear replacement expression while checking the
    # withdrawn clause. Do not reconstruct operands from differing IDs.
    # If one operand survived on its own, the reduced check below still
    # requires both operands to match this digit and independent evidence
    # for the discarded operator. Never drop an explicit replacement sign.
    stated=re.fullmatch(rf"(\d{{1,2}}[、,]?(?:じゃなくて|ではなくて|じゃないよ|じゃない|ではない|でなく)[。、, ]*)([1-9])({ops})([1-9])((?:だよ|です|ね)[。!！?？]*)",numeric)
    if stated:numeric=stated[1]+stated[2]+stated[4]+stated[5]
    # Speech recognition can reduce a repeated operand in the withdrawn
    # clause to a single digit. A second spoken operator and matching last
    # digit on BOTH sides are required before using this candidate.
    reduced=re.fullmatch(r"([1-9])([、,]?(?:じゃなくて|ではなくて|じゃないよ|じゃない|ではない|でなく)[。、, ]*)(\1\1)((?:です|ね|だよ)[。!！?？]*)",numeric)
    if reduced:numeric=reduced[1]+numeric
    correction = re.fullmatch(
        rf"([1-9]\d{{0,2}})({ops})?(\d{{1,3}})([、,]?(?:じゃなくて|ではなくて|じゃないよ|じゃない|ではない|でなく)[。、, ]*)"
        r"([1-9]\d{1,3})((?:だよ?|です|ね|は(?:いくつ|いくら)?|の(?:答え|結果)(?:だけ)?(?:は|(?:を)?(?:教えて|言って|お願い)(?:ね|ください)?))[。!！?？]*)",
        numeric)
    distorted=None
    if not correction:
        # Occasionally the replacement starts with a katakana fragment.
        # Recheck it only when the first operand's reading, the entire
        # sign and the last operand survive. Neither half can stand alone.
        distorted=re.fullmatch(
            r"([1-9])([1-9])([、,]?(?:じゃなくて|ではなくて|じゃないよ|じゃない|ではない|でなく)[。、, ]*)"
            r"([ァ-ヶー]{1,4})(タス|ヒク|カケル|ワル)\2(だよ?|です|ね)([。!！?？]*)",numeric)
        if not distorted:return text
        first=distorted[4].translate(_NUMERIC_KANA)
        if first in _SPOKEN_DIGITS:
            if _SPOKEN_DIGITS[first]!=distorted[1]:return text
        elif not any(s[-2:]==first[-2:] and n==distorted[1] for s,n in _SPOKEN_DIGITS.items() if len(s)>=3):
            return text
    if distorted:
        a,b,join=distorted[1],distorted[2],distorted[3]
        op,digits,end=None,a+b,distorted[6]+distorted[7]
    else:
        a,op,b,join,digits,end=correction.groups()
    if a+b!=digits:return text
    rate=audio.rate
    frame=rate//100
    def clauses(origin):
        active=[i for i in range(origin,len(audio.data)-frame+1,frame)
                if sum(x*x for x in audio.data[i:i+frame])>frame*.009**2]
        gaps=[(a+frame,b) for a,b in zip(active,active[1:])
              if b-a>=.14*rate and a-active[0]>=.8*rate and active[-1]-b>=.66*rate]
        if gaps:
            start,stop=max(gaps,key=lambda g:g[1]-g[0])
            return active,start,stop
    clip=clauses(0)
    if not clip:return text
    sound,left,right=clip
    # The recognizer sometimes outputs the unconverted reading of a
    # number, or the last mora when a short window starts mid-word.
    fragments="".join(sorted({w[-1] for w in _SPOKEN_DIGITS if len(w)>1}))
    tail=re.compile(r"([0-9"+fragments+r"]|"+kana+r")?("+ops+r")([0-9]{1,3}|"+kana+r")(.*)")
    # Decode the final request first. Alternate lead-in silence and cut
    # points so browser resampling does not hide a short initial consonant.
    final=((.29,.08),(.35,.16),(.25,.16),(.26,.16),(.19,.16),(.21,.16),(.30,.08),(.37,.16),(.27,.16),(.33,.16))
    initial=((.29,.16),(.35,.16),(.37,.16),(.25,.16),(.21,.16),(.19,.16),(.27,.16),(.33,.16))
    # A window over the final syllables may reveal the operation and
    # second operand, while an independent prefix identifies the first.
    # Carry at most one compatible sign between these different cuts.
    final_sign=None
    short_hint=False
    # The same prefix may be requested once to resolve a partial suffix,
    # then again to check an explicit question. Reuse only the exact audio
    # cut for this call. Never reuse a recording across turns.
    prefix_words={}

    def probe(start,stop,ending,offsets):
        votes={}
        complete_numeral=0
        original_heard=False
        # A prefix such as 「二足」 is incomplete. Corroborate it only
        # with a full sign, its matching operand and ending on another
        # cut, when the withdrawn clause already had a different sign.
        corroborate_plus=(start==right and short_hint and len(digits)==2 and op and symbols[op]!='たす')
        for i,(shift,pad) in enumerate(offsets):
            # When several shifts reveal no sign, avoid decoding the same
            # long suffix over and over. Check short prefixes instead.
            # If four different starts still yield a complete numeral, the
            # speaker may simply have repeated an ID. Skip slower probes.
            if i==4 and len(digits)==2 and original_heard and complete_numeral==4 and not votes:return False
            if not votes and i==(6 if len(digits)==2 and start==right else 4):break
            body=audio.data[start+round(shift*rate):stop]
            if len(body)<.30*rate:continue
            window=pcm.Mono(array.array('f',[0])*round(rate*pad)+body+array.array('f',[0])*round(rate*.20),rate)
            candidate=recognizer.run(window,"verbatim","").strip(" 、。,.?!！？")
            spoken=candidate.translate(numbers).translate(_NUMERIC_KANA)
            if re.fullmatch(r"[\d十百千]{2,}"+re.escape(ending.strip(' 、。,.?!！？')),spoken):
                complete_numeral+=1
                original_heard|=spoken.startswith(digits)
            m=tail.fullmatch(spoken)
            if (not m and corroborate_plus and spoken[:1] not in _SPOKEN_DIGITS
                    and re.match(r"[ぁ-ん](?:たす|足す)"+digits[1],spoken)):
                m=tail.fullmatch(spoken[1:])
            if not m:continue
            last=_SPOKEN_DIGITS.get(m[3],m[3])
            if not digits.endswith(last) or len(last)>=len(digits):continue
            first=digits[:-len(last)]
            if (m[1] and not first.endswith(_SPOKEN_DIGITS.get(m[1],m[1]))
                    and not any(n==first and w.endswith(m[1]) for w,n in _SPOKEN_DIGITS.items())):continue
            if m[4].rstrip('よ')!=ending.strip(' 、。,.?!！？').rstrip('よ'):continue
            key=(first,symbols[m[2]],last)
            votes[key]=votes.get(key,0)+1
            paired=start==right and final_sign is not None
            if len(votes)>1 or (paired and key[1]!=final_sign):return False
            if votes[key]>=2 or paired or (corroborate_plus and key[1]=='たす'):return key
        # A recognizer can collapse "12 plus 4" to "124" once it hears
        # the last digit. Recheck the *start* of the final phrase, and only
        # accept an explicit first operand immediately followed by a sign.
        # Unrelated suffixes, ranges and inconsistent decodes never vote.
        if start!=right or not ending.startswith(('の答え','の結果')):return
        lengths=((.80,.88,.68,.64,.72,.56,.92) if len(digits)>2 else (.68,.64,.56,.72,.52,.60,.80,.88))
        # A prefix may end in 「割」 without the final る. It only counts
        # inside an explicit, isolated change of expression. A percentage
        # or an ordinary quoted number is not a calculation.
        division=0
        partial_plus=short_hint
        for length in lengths:
            if len(digits)==2 and length>.8 and not votes:break
            cut=start+round(length*rate)
            if cut>=stop-.28*rate:continue
            window=pcm.Mono(array.array('f',[0])*round(rate*.16)+audio.data[start:cut]+
                            array.array('f',[0])*round(rate*.2),rate)
            phrase=recognizer.run(window,"verbatim","").strip(" 、。,.?!！？").translate(numbers)
            phrase=phrase.translate(_NUMERIC_KANA)
            if len(digits)==2 and phrase==digits[0]+"割":
                division+=1
            if len(digits)==2 and phrase==digits[0]+'足':partial_plus=True
            m=re.fullmatch(r"(\d{1,3}|"+kana+r")("+ops+r")(\d{0,3})",phrase)
            if not m:continue
            first=_SPOKEN_DIGITS.get(m[1],m[1])
            if not digits.startswith(first) or len(digits)<=len(first):continue
            last=digits[len(first):]
            if m[3] and last!=m[3]:continue
            key=first,symbols[m[2]],last
            votes[key]=votes.get(key,0)+1
            if len(votes)>1 or (final_sign and key[1]!=final_sign):return False
            if votes[key]>=2 or final_sign:return key
        if partial_plus and len(digits)==2 and len(votes)==1 and (digits[0],'たす',digits[1]) in votes:
            return digits[0],'たす',digits[1]
        if division>=2:
            key=(digits[0],"わる",digits[1])
            if (not votes or key in votes) and (not final_sign or final_sign==key[1]):return key

    def lead_in(start,stop,limit,speed):
        cut=min(stop,start+round(limit*rate))
        key=(start,cut,speed)
        if key not in prefix_words:
            body=audio.data[start:cut]
            window=pcm.Mono(array.array('f',[0])*round(rate*.14)+body+array.array('f',[0])*round(rate*.18),round(rate*speed))
            hints="足す=タス\n引く=ヒク\n掛ける=カケル\n割る=ワル"
            word=recognizer.run(window,"verbatim",hints).strip(" 、。,.?!！？")
            prefix_words[key]=word.translate(numbers).translate(_NUMERIC_KANA)
        return prefix_words[key]

    def number_and_sign(start,stop,possible=None):
        """Recheck the lead-in, requiring an explicit number and sign.
        A clipped suffix containing a sign and the second digit is supporting
        evidence only. A contradiction requires two consistent prefixes.
        """
        nonlocal short_hint
        if len(digits)!=2 or stop-start<rate*.88:return
        votes={}
        pattern=re.compile("([1-9]|"+kana+")("+ops+")([1-9]|"+kana+r")?(?:じゃ(?:な(?:い(?:よ)?)?)?)?")
        cuts=((.60,1),(.76,1),(.60,.92),(.84,1),(.68,.9),(.64,1),(.94,.90),(1.22,1.05))
        if possible is not None:cuts=((.60,.92),(.48,1),(.60,1),(.54,1),(.66,.92),(.84,1))
        for limit,speed in cuts:
            norm=lead_in(start,stop,limit,speed)
            # A cut immediately after the first syllable is incomplete.
            # Only use it to corroborate a separate full sign, never alone.
            if possible is not None and norm==digits[0]+'足':
                short_hint=True
                if final_sign=='たす' and possible=={'たす'}:return digits[0],final_sign,digits[1]
            m=pattern.fullmatch(norm)
            if not m or _SPOKEN_DIGITS.get(m[1],m[1])!=digits[0]:continue
            if m[3] and _SPOKEN_DIGITS.get(m[3],m[3])!=digits[1]:continue
            sign=symbols[m[2]]
            paired=start==right and final_sign is not None
            if (votes and sign not in votes) or (paired and sign!=final_sign):return False
            votes[sign]=votes.get(sign,0)+1
            if possible and sign not in possible:return False
            if votes[sign]>=2 or paired or possible=={sign}:return digits[0],sign,digits[1]

    ending_request=end.startswith(('の答え','の結果','は'))
    def isolated(start,stop):
        """Listen to two offsets of the same syllables. Provide no digits,
        answer or expected operation as hints. A stable sign AND second
        operand are required, together with the original operand pair.
        """
        nonlocal final_sign
        if len(digits)!=2 or stop-start<rate*.66:return
        hints="足す=タス\n引く=ヒク\n掛ける=カケル\n割る=ワル"
        withdrawn=start!=right
        if withdrawn:
            offsets=((.30,1.06,.90),(.27,.89,1),(.18,1.08,1),(.23,1.21,1),(.23,.82,.94),(.33,1.26,1),
                     (.35,1.12,.94),(.37,1.32,1.10),(.21,.97,1),(.27,1.02,.88),(.20,1.11,1),
                     (.30,1.23,1),(.28,1.39,1.05),(.17,1.30,1.07),(.36,1.07,.89),(.26,1.27,.93))
            suffix=r"(?:じゃ(?:な(?:い(?:よ)?|く(?:て)?)?)?|で(?:は(?:な(?:い|く(?:て)?)?)?)?)?"
        else:
            # Vary the lead-in and the time scale. Avoid relying on the
            # middle of a numeral alone: 十 can sound like an isolated 足す.
            offsets=((.23,1.08,.84),(.30,1.29,1),(.22,.78,1),(.22,.78,.92),(.15,1.18,1),
                     (.06,.98,1),(.23,1.37,.90),(.33,1.20,.95),(.31,.98,.81),(.28,1.39,1.05),(.26,.87,.87),(.32,.93,.92))
            if ending_request and not hundred:
                offsets=offsets[:7]+((.08,.94,.92),(.19,1.02,.90))+offsets[7:]
            if not ending_request:
                offsets=offsets[:5]+((.31,.98,.81),(.28,1.39,1.05),(.23,1.07,.80),(.24,1.04,.85),(.19,1.02,.90),(.22,.92,.8))+offsets[5:8]
            # Include a shorter, centered pair before the noun or the
            # assertion. Changing the tail also helps when the first mora
            # of an utterance is clipped by the input device.
            if ending_request:
                offsets=offsets[:5]+((.27,.86,1),(.31,.86,1))+offsets[5:]
            elif stop-start>.92*rate:
                offsets=offsets[:5]+((.35,.86,.92),(.35,1.06,.92))+offsets[5:]
            suffix=r"(?:の(?:こ|答(?:え(?:だ(?:け)?)?)?|子)?|だ|だよ|です|は(?:いくつ|いくら)?)?"
        head_token=r"[0-9]|"+kana+r"|[ぁ-ん]"
        pattern=re.compile("("+head_token+r")?("+ops+r")([0-9]|"+kana+r")"+suffix)
        first_vote=None
        complete=False
        literal_count=0
        heard_sign=False
        possible=set()
        check_prefix=not (withdrawn or hundred or fragment or short_plus or reduced)
        slow_ending=not withdrawn and not stated and end.startswith('です')
        if slow_ending:
            # A cut just before 「す」 still contains both the operator
            # and its operand. Allow that partial ending in this case only.
            pattern=re.compile("("+head_token+r")?("+ops+r")([0-9]|"+kana+r")(?:で|です)?")
            if stop-start>=rate*1.14:
                offsets=offsets[:11]+((.39,1.06,1),(.43,1.06,1))+offsets[11:]
        for i,(offset,limit,speed) in enumerate(offsets):
            # If three early cuts and the original transcript all contain
            # the same literal number, with no sign even in a fragment,
            # leave it alone. Do not spend a dozen more passes on an ID.
            if i>=4 and not withdrawn and not heard_sign and literal_count>=3:return False
            attempts=10 if withdrawn else (11 if heard_sign else 8)
            if slow_ending and not first_vote and not literal_count and stop-start>=rate*1.14 and heard_sign:
                attempts+=2
            if i>=attempts and not first_vote:break
            body=audio.data[start+round(rate*offset):min(stop,start+round(rate*limit))]
            if len(body)<.27*rate:continue
            window=pcm.Mono(array.array('f',[0])*round(rate*.14)+body+array.array('f',[0])*round(rate*.18),round(rate*speed))
            word=recognizer.run(window,'verbatim',hints).strip(' ?？、。!！')
            normalized=word.translate(numbers).translate(_NUMERIC_KANA)
            if not withdrawn:
                heard_sign|=bool(re.search(r"足|割|掛|引|たす|たし|わる|かけ|ひく|[×÷+\-]|ぷらす|まいなす|プラス|マイナス",normalized))
                if re.fullmatch(digits+r"(?:だよ|だ|です|は|ね|の|の答え|の結果)?",normalized):
                    literal_count+=1
            found=pattern.fullmatch(normalized)
            if not found:continue
            head=_SPOKEN_DIGITS.get(found[1],found[1])
            if _SPOKEN_DIGITS.get(found[3],found[3])!=digits[1]:continue
            if not withdrawn and (not head or head==digits[0] or re.fullmatch('[ぁ-ん]',head)):
                possible.add(symbols[found[2]])
            if head and head!=digits[0]:
                if not any(n==digits[0] and w.endswith(head) for w,n in _SPOKEN_DIGITS.items()):continue
            else:complete=True
            sign=symbols[found[2]]
            if first_vote and first_vote!=sign:
                # A single surviving digit cannot prove a withdrawn
                # expression. In a repeated pair, resolve clashing tails
                # only if two independent prefixes confirm one of them
                # together with the first operand.
                if withdrawn and reduced:
                    prefix=number_and_sign(start,stop)
                    if prefix and prefix[1] in (first_vote,sign):return prefix
                if not check_prefix:return False
                return number_and_sign(start,stop,possible) or False
            if first_vote and complete:return digits[0],sign,digits[1]
            first_vote=sign
        if not withdrawn and first_vote:
            final_sign=first_vote
        if check_prefix and (possible or heard_sign or (not ending_request and not literal_count)):
            return number_and_sign(start,stop,possible)

    def replacement():
        if stated:return stated[2],symbols[stated[3]],stated[4]
        found=isolated(right,sound[-1]+frame)
        if found is not None:return found
        # An apparent hundred in a result request needs a separately
        # confirmed subtraction. A literal statement is excluded.
        if hundred:return number_and_sign(right,sound[-1]+frame) if hundred[1] else None
        if end.startswith('は'):
            found=number_and_sign(right,sound[-1]+frame)
            if found is not None:return found
        return probe(right,sound[-1]+frame,end,final)

    after=replacement()
    tens=(digits[0]+'0',digits[0]+'十') if digits[0]!='1' else ('10','1十','十')
    # The capture clock can shift the 10 ms grid by several ms. Only
    # retry an inconclusive but audible sign. Never break a tie, replace
    # a clear number or pool weak evidence across the two alignments.
    signal=final_sign or ('たす' if short_hint and op else None)
    if (after is None and signal and len(digits)==2 and not hundred
            and (not op or symbols[op]!=signal)
            and not any(word in tens for word in prefix_words.values())
            and (ending_request or short_hint or lead_in(right,sound[-1]+frame,.60,.92) not in (*tens,digits))):
        offset=next((i for i,x in enumerate(audio.data) if abs(x)>.03),0)%frame
        other=clauses(offset) if offset else None
        if other and abs(other[2]-right)<=frame and abs(other[1]-left)<=frame:
            sound,left,right=other
            original=final_sign,short_hint,prefix_words
            final_sign,short_hint,prefix_words=None,False,{}
            again=replacement()
            if again and again[1]==signal:after=again
            else:
                final_sign,short_hint,prefix_words=original
                sound,left,right=clip
    if (not after and not (op or stated or fragment or reduced or short_plus or hundred or ending_request or distorted)
            and len(digits)==2 and digits[0]!=digits[1]):
        # Both sides can collapse to the same number. Keep the final
        # number untouched. Only recover the retracted operator if the
        # final prefix supports a number AND the earlier phrase proves it.
        heard=lead_in(right,sound[-1]+frame,.60,.92)
        if heard==digits and lead_in(right,sound[-1]+frame,.54,.93) in (*tens,digits):
            if any(re.search(ops,s) for s in prefix_words.values()):return text
        elif heard not in tens:return text
        old=probe(sound[0],left,join,initial)
        if old is None and lead_in(sound[0],left,.60,.92) not in (*tens,digits):old=isolated(sound[0],left)
        if old and old[0]+old[2]==digits:return ''.join(old)+join+digits+end
    if not after or fragment and after[1]!='ひく' or short_plus and after[1]!='たす':return text
    # The recognizer occasionally writes a subtraction as 百 or a zero
    # between the repeated digits. Never drop that zero without hearing
    # subtraction or a complete division with both operands, plus an
    # independent operation on the other side.
    if hundred and hundred[1] and after[1]!='ひく':return text
    # Prefer the full withdrawn expression. A clipped exit from 「足す」
    # must not override the operation heard with both adjacent digits.
    before=(a,symbols[op],b) if op else probe(sound[0],left,join,initial)
    if before is None and not reduced and (after[1]=='わる' or stated or short_plus or hundred or digits[0]==digits[-1]):
        before=number_and_sign(sound[0],left)
    if before is None:before=isolated(sound[0],left)
    if distorted and (not before or after[1]!=symbols[distorted[5].translate(_NUMERIC_KANA)]):return text
    if hundred and not before:return text
    if hundred and not hundred[1] and before[1]!='ひく':
        # For an apparent three-digit number, two clipped 「割る」 tails
        # alone do not justify dropping 百. Confirm both operands AND the
        # operator with the beginning of that same clause still present.
        if before[1]!='わる' or after[1]=='わる' or left-sound[0]<.92*rate:return text
        hints="たす=タス\nひく=ヒク\nわる=ワル\nかける=カケル\nじゅう=ジュウ\nひゃく=ヒャク"
        for offset,limit in ((.03,.86),(.06,1.06)):
            body=audio.data[sound[0]+round(offset*rate):min(left,sound[0]+round(limit*rate))]
            window=pcm.Mono(array.array('f',[0])*round(rate*.14)+body+array.array('f',[0])*round(rate*.18),rate)
            phrase=recognizer.run(window,'verbatim',hints).strip(' ?？、。!！').translate(numbers).translate(_NUMERIC_KANA)
            sign=re.fullmatch("([1-9]|"+kana+")(?:割る|わる)([1-9]|"+kana+")(?:じゃ(?:ない)?)?",phrase)
            if not sign or tuple(_SPOKEN_DIGITS.get(x,x) for x in sign.groups())!=before[::2]:return text
    if before is False or not before and (reduced or after[1]=="わる"):return text
    if before and (before[::2]!=after[::2] or before[1]==after[1]):return text
    # A mid-word cut can decode the long vowel of 十 as 足す twice.
    # Never override the original numeral if a cut retaining the first
    # digit still ends in a clear tens reading (e.g. 70 in 七十二).
    if after[1]=='たす' and not ending_request and not stated and not short_plus and len(digits)==2:
        prefix=lead_in(right,sound[-1]+frame,.60,.92)
        if prefix in tens:return text
        # The long vowel can merge with the following consonant. Only
        # recheck a shorter prefix if that first cut was itself a numeral.
        if re.fullmatch(digits[0]+r"[0-9]",prefix) and lead_in(right,sound[-1]+frame,.54,.93) in tens:return text
    if not before and not end.startswith(('の答え','の結果')):return text
    return (''.join(before) if before else digits)+join+''.join(after)+end


_READ_DIGITS=re.compile(
    r'((?:この|次の)数字を(?:そのまま)?(?:読んで|読み上げて)(?:ね|ください)?[、,。: ：!]*)'
    r'([0-9一二三四五六七八九十〇零][0-9一二三四五六七八九十〇零、, ]{1,32})([。!]?)')


def _small_group(word):
    """Do not treat parts containing 万, 千, 百 or units as separate values."""
    word=word.strip(' 、。,.!！')
    if re.fullmatch(r'[0-9]{1,2}',word):return word
    if re.fullmatch(r'[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九]',word):
        from .choices import integer
        return str(integer(word))
    if word in ('〇','零'):return '0'


def _readback_groups(recognizer,audio,text):
    """Restore separators only in an explicit numerical read-back.

    Recheck short groups isolated by real pauses after the instruction. No
    guesses from digit count, previous turns, or a list of expected values.
    """
    match=_READ_DIGITS.fullmatch(text)
    if not match:return text
    pieces=re.split(r'[ ,、]+',match[2].strip(' 、,'))
    if len(pieces)>1 and all(_small_group(p) for p in pieces):
        return match[1]+'、'.join(pieces)+match[3]
    digits=''.join(pieces)
    if not re.fullmatch('[0-9]{2,16}',digits) or len(audio.data)>audio.rate*16:return text
    data,rate=audio.data,audio.rate
    step=rate//100
    active=[i for i in range(0,len(data)-step+1,step)
            if sum(x*x for x in data[i:i+step])>step*.009**2]
    pauses=[(i+step,j) for i,j in zip(active,active[1:]) if j-i-step>=rate*.25]
    if not 2<=len(pauses)<=6 or pauses[0][0]-active[0]<rate*.48:return text
    spans=list(zip([j for _,j in pauses],[i for i,_ in pauses[1:]]+[active[-1]+step]))
    if any(j-i>rate*1.65 or j-i<rate*.10 for i,j in spans):return text

    def read(i,j,margin):
        silence=array.array('f',[0])*int(rate*margin)
        extra=int(.06*rate)
        part=pcm.Mono(silence+data[i-extra:j+extra]+silence,rate)
        return _small_group(recognizer.run(part,'verbatim',''))

    groups=[read(i,j,.16) for i,j in spans]
    if not all(groups):return text
    joined=''.join(groups)
    if joined!=digits:
        # If the very last mora was clipped by whole-utterance decoding,
        # require independent confirmation of every group with different
        # padding. Never invent an omitted digit from context alone.
        if (len(groups)<3 or len(digits)<5 or joined[:-1]!=digits or len(groups[-1])!=2 or
                any(read(i,j,.29)!=value for (i,j),value in zip(spans,groups))):return text
    return match[1]+'、'.join(groups)+match[3]


def spoken_numbers(recognizer,audio,text):
    if _READ_DIGITS.fullmatch(text):return _readback_groups(recognizer,audio,text)
    # にじゅっぷん can be segmented as に + 10分. Require the extra
    # time particle and a departure/arrival verb, never a duration.
    if not re.search(r"[「『“]|翻訳|復唱|読み方|文字起こし|そのまま|例文|表記",text):
        text=re.sub(r"(?<!\d)([01]?\d|2[0-3])時に10分(?=に(?:出発|発車|着く|到着|開演|開場|開始|集合|出る))",r"\g<1>時20分",text)
    if re.search('じゃな|ではな|でなく',text):
        return _repeated_operands(recognizer,audio,text)
    return _spoken_product(recognizer,audio,text)


# Context licenses a second listen, never a substitution on its own. Both
# independent padding choices must yield the same alternative and surroundings.
_AMBIGUOUS = (
    (re.compile(r"書[きけ]直"),re.compile(r"(?:掛け|かけ)直"),r"電話|通話|留守電|不在着信|発信",r"原稿|メール|手紙|レポート|作文|書類|文章|文書|下書き|書き方|修正|履歴書"),
    (re.compile(r"(?:掛け|かけ)直"),re.compile(r"書き直"),r"原稿|手紙|レポート|作文|書類|文書|下書き|履歴書",r"電話|通話|留守電|着信|発信|掛け算"),
    (re.compile(r"講演"),re.compile(r"公園"),r"散歩|遊具|滑り台|ブランコ",r"登壇|発表|講師|セミナー|講演会|講演者"),
    (re.compile(r"公園"),re.compile(r"講演"),r"登壇|講師|セミナー|講演会",r"散歩|遊具|滑り台|ブランコ"),
    # "kaikei" may lose its initial plosive next to a VAD boundary. Only
    # revisit an assignment, not an illustration or an explanation of events.
    (re.compile(r"背景(?=.{0,26}(?:担当|係|分担|引き継ぎ|だれ|誰))"),re.compile(r"会計"),
     r"会計(?:担当|係|を|は|が|と|に)",r"背景(?:色|画|設定|を|に)|画像|デザイン|写真|絵|撮影|イラスト|素材|風景|事情|由来|経緯|理由|ポスター|大道具|美術|壁紙|合成|描[いくき]"),
    (re.compile(r"視界(?=.{0,21}(?:担当|係|分担|引き継ぎ|だれ|誰))"),re.compile(r"司会"),
     r"司会(?:担当|係|を|は|が|と|に|者)",r"視野|視力|視線|見え|照明|妨げ|遮[るり]|前方|運転|見通し|死角|良好|不良|濃霧|歯科"),
    # In a request to look inside a document, shouko and hyoukou may
    # collapse. The word alone is never sufficient to make a correction.
    (re.compile(r"証拠(?=(?:を|が|って|は|の箇所))"),re.compile(r"標高"),
     r"標高",r"根拠|立証|検証|証明|事件|捜査|裁判|法廷|報告書|引用|該当しない"),
)

# A speaker may be assigning both scenery and accounts. Avoid disambiguating
# on the basis of the same conversation if it already contains both topics.
_ROLE_CONFLICTS={"会計":"背景","司会":"視界"}
_DOMAIN_CONFLICTS={**_ROLE_CONFLICTS,"標高":"証拠"}

def recognition_domains(prior):
    """Pass only eligible domain flags to the local worker, never the conversation."""
    if not prior:
        return 0
    return sum(1<<i for i,(_,alt,topic,blocker) in enumerate(_AMBIGUOUS)
               if re.search(topic,prior) and not re.search(blocker,prior)
               and not (alt.pattern in _DOMAIN_CONFLICTS and _DOMAIN_CONFLICTS[alt.pattern] in prior))


def correct_utterance(recognizer,audio,raw,prior=""):
    return corroborate(recognizer,audio,spoken_numbers(recognizer,audio,raw),prior)


def corroborate(recognizer,audio,text,prior):
    if (not prior or not text or len(audio.data)>audio.rate*12 or
            re.search(r'訂正|違[いう]|じゃなく|ではなく|やめて|翻訳|復唱|そのまま|検索|表記|漢字|読み方|文字起こし|[「『“"]',text)):
        return text
    if not any(pattern.search(text) for pattern,*_ in _AMBIGUOUS):
        return text
    if callable(prior):
        prior=prior()
    if not prior:
        return text
    domains=prior if type(prior) is int else recognition_domains(prior)
    for i,(original,alternative,_,blocker) in enumerate(_AMBIGUOUS):
        if (len(original.findall(text))!=1 or alternative.search(text) or
                not domains & (1<<i) or re.search(blocker,text)):
            continue
        if alternative.pattern=="標高" and not re.fullmatch(
                r"(?:(?:今|さっき|直前|先ほど)の|この|その)?資料(?:の中)?(?:から|で|に)[\s、,]*"
                r"証拠(?:を|が|って|は|の箇所を)[\s、,]*(?:探して|見つけて|ある|あります|示して|教えて).{0,10}",text):
            continue
        def shape(s):
            return re.sub(r"[\s、。,.？！!?]","",s)
        before=shape(original.sub("□",text))
        votes=[]
        samples=audio.data
        pads=((.16,.23),(.24,.14))
        # Browser pre-roll moves the initial consonant relative to encoder frames.
        # For a suspect onset, align both new listens to the first audible frame.
        if alternative.pattern in _ROLE_CONFLICTS and original.match(text):
            edge=next((n for n,v in enumerate(samples[:audio.rate]) if abs(v)>=.004),0)
            if edge>round(.08*audio.rate):
                samples=samples[edge-round(.04*audio.rate):]
                pads=((.16,0),(.21,0))
        if alternative.pattern=="標高":
            # Keep a margin around the detected voice. Two distinct encoder
            # alignments must agree on the entire sentence without prompting.
            edge=next((n for n,v in enumerate(samples[:audio.rate]) if abs(v)>=.004),0)
            tail=next((n for n,v in enumerate(reversed(samples[-audio.rate:])) if abs(v)>=.004),0)
            samples=samples[max(0,edge-round(.03*audio.rate)):len(samples)-max(0,tail-round(.04*audio.rate))]
            pads=((.03,.08),(.12,.08))
        for left,right in pads:
            window=pcm.Mono(array.array("f",[0])*round(audio.rate*left)+samples+
                            array.array("f",[0])*round(audio.rate*right),audio.rate)
            decoded=recognizer.run(window,"verbatim","")
            alternatives=alternative.findall(decoded)
            if len(alternatives)!=1 or shape(alternative.sub("□",decoded))!=before:
                return text
            votes.append(alternatives[0])
        if votes[0]==votes[1]:
            return original.sub(votes[0],text)
    return text


def pronunciation(text, prefs):
    """Apply user's local pronunciations only to the audio, never to history or LLM input."""
    from .config import reading_entry
    words = {}
    detail = prefs.get('detail',{})
    if detail.get('ttsReadingMode')!='off' and detail.get('readingPersonal',True):
        from .extended_voice import dictionary
        if detail.get('useTerms',True):
            words.update((spelling,kana) for kana,spelling in dictionary(detail.get('voiceTerms','')))
        words.update(dictionary(detail.get('readTerms','')))
    for line in prefs.get("pronunciations","").splitlines():
        word, reading = reading_entry(line)
        if word.strip() and reading.strip():
            words[word.strip()] = reading.strip()
    if prefs.get("userName","").strip() and prefs.get("userReading","").strip():
        words[prefs["userName"].strip()] = prefs["userReading"].strip()
    if prefs.get("skipLinks"):
        text = re.sub(r"https?://[^\s。、！？」）]+","リンク",text)
    if words:
        pattern = "|".join(map(re.escape, sorted(words, key=len, reverse=True)))
        text = re.sub(pattern, lambda m: words[m.group()], text)
    if len(text)>2000:
        raise ValueError("読み方の指定が長すぎます。設定の読み方辞書を確認してください。")
    return text


class Speech:
    def __init__(self):
        self.asr = None
        self.asr_lock = threading.Lock()
        self.speaker = irodori.Speaker()
        self.active = None
        self.guard = threading.Lock()
        self.asr_last = self.tts_last = time.monotonic()
        self.hold_asr = self.hold_tts = 0
        self.aux_held = False
        self.voice_epoch = 0
        self.purge_seconds = 20

    def policy(self, detail):
        self.purge_seconds = detail.get('ttsPurgeSeconds',20) if detail.get('ttsPurgeEnabled',True) else None

    def standby(self, session):
        """End the bounded recording-session lease without opening a new worker."""
        self.voice_epoch += 1
        if self.hold_tts:
            self.tts_last = time.monotonic()
        self.hold_asr = self.hold_tts = 0
        if self.aux_held and session is not None:
            self.aux_held = False
            try:
                session.workspace.local(session,'conversation',{'active':False},timeout=2)
            except (OSError,ValueError):
                pass  # The secondary engine also expires the lease on its own.
        if self.purge_seconds==0:
            self.release()

    @staticmethod
    def uses_auxiliary(detail):
        return (detail.get('ttsEngine','cpu_balance')!='cpu_balance'
                or detail.get('ttsAccent','auto')!='auto' or detail.get('ttsDialect','auto')!='auto'
                or detail.get('autoEmotion') is False)

    def warm(self, settings, stopping, *, session=None):
        """Prepare only the selected engines, without capturing or playing audio."""
        detail=settings.get("tuning",{}).get("detail",{})
        ready=dict(asr=False,tts=False)
        epoch=self.voice_epoch
        if stopping.is_set():
            return ready
        self.policy(detail)
        if not detail.get("holdVoice",True):
            self.standby(session)
            return ready
        voice=settings.get("voice")
        if session is not None:
            # Renewed by the visible voice session. A crashed tab cannot retain a lease.
            until=time.monotonic()+90
            self.hold_asr=until if detail.get('voiceEngine','haas15_q4')=='haas15_q4' else 0
            self.hold_tts=until if settings.get('speech') and not self.uses_auxiliary(detail) else 0
        if (settings.get("speech") and voice in VOICES and TTS.is_file()
                and not self.uses_auxiliary(detail) and self.speaker.lock.acquire(blocking=False)):
            try:
                if not stopping.is_set():
                    if detail.get("ttsReadingMode","auto")=="auto":
                        engine.warm()
                    self.speaker.prepare(TTS, MODELS["tts"]["decoder"], VOICES[voice])
                    self.tts_last=time.monotonic()
                    ready["tts"]=True
            except (OSError,RuntimeError,ValueError,KeyError):
                # The real speech job retries and reports any persistent failure.
                self.speaker.close()
            finally:
                self.speaker.lock.release()
        if (detail.get("voiceEngine","haas15_q4")=="haas15_q4" and ASR.is_file()
                and self.asr_lock.acquire(blocking=False)):
            try:
                if not stopping.is_set():
                    if not self.asr:self.asr=haas.Recognizer(ASR)
                    self.asr_last=time.monotonic()
                    ready["asr"]=True
            except (OSError,RuntimeError,ValueError):
                pass
            finally:
                self.asr_lock.release()
        if session is not None and not stopping.is_set() and self.voice_epoch==epoch:
            self._warm_other(session,settings,detail,ready,stopping,epoch)
        return ready

    def _warm_other(self, session, settings, detail, ready, stopping, epoch):
        from . import extended_voice as extended
        voice=settings.get("voice")
        hearing=detail.get("voiceEngine")
        speaking=bool(settings.get("speech") and voice in VOICES and self.uses_auxiliary(detail))
        local=session.workspace.local
        # No WSL process is launched just for warmup. Only the selected worker
        # may be primed. A failed warmup does not change the selected engine.
        if self.aux_held and not speaking:
            self.aux_held=False
            try:local(session,'conversation',{'active':False},timeout=2)
            except (OSError,ValueError):pass
        if hearing in ("haas15_q8","haas15_q8_gpu"):
            try:
                ready['asr']=bool(local(session,'asr-warm',dict(engine=hearing))[-1].get('ready'))
            except (OSError,ValueError):pass
        if not speaking or stopping.is_set() or self.voice_epoch!=epoch or detail.get("ttsEngine","").startswith("cpu_wsl"):
            return
        try:
            args=extended.voice_profile(voice,detail,settings.get('tuning',{}).get('characterMode','auto'))
            extended.sync_purge(session,detail)
            if stopping.is_set() or self.voice_epoch!=epoch:return
            local(session,'conversation',{'active':True})
            self.aux_held=True
            if self.voice_epoch!=epoch or stopping.is_set():
                self.standby(session)
                return
            if args.get('engine') in ('pdd2','pdd4'):
                args['prime_voice']=True
            status=local(session,'tts-prepare',args)[-1]
            ready['tts']=bool(status.get('ready'))
            if status.get('low') and self.aux_held and self.voice_epoch==epoch:
                self.aux_held=False
                local(session,'conversation',{'active':False},timeout=2)
        except (OSError,ValueError,KeyError):
            pass

    def recognize(self, data, prior="", *, mode="verbatim", keywords=""):
        ok, audio = pcm.unpack(data)
        if not ok:
            raise ValueError("モノラルPCMのWAVを送信してください。")
        if not audio:
            return ""
        with self.asr_lock:
            if not ASR.is_file():
                raise ValueError("Haas の重みを準備してください。")
            if not self.asr:
                self.asr = haas.Recognizer(ASR)
            self.asr_last = time.monotonic()
            raw="".join(self.asr.run(c, mode, keywords) for c in pcm.chunks(audio)).strip()
            return correct_utterance(self.asr,audio,raw,prior)

    def synthesize(self, text, voice, job, prefs=None, *, session=None):
        if not TTS.is_file():
            raise ValueError("Irodori の重みを準備してください。")
        if voice not in VOICES or not isinstance(text, str) or not 0 < len(text.strip()) <= 350:
            raise ValueError("読み上げの内容と話者を確認してください。")
        clean = pronunciation(text.strip() or text, prefs or {})
        role=(prefs or {}).get("characterMode","auto")
        if role=="auto":role=voice
        # Preserve the daily engine's dialect and accent readings.
        detail=(prefs or {}).get('detail',{})
        dialect=detail.get('ttsDialect','auto')
        accent=detail.get('ttsAccent','auto')
        accented=accent=='en' or accent=='auto' and voice in ('emma','kei')
        regional=role in ('osaka','hakata','kyoto','hiro','edo') if dialect=='auto' else dialect!='standard'
        from .reading_terms import matches
        mode=detail.get("ttsReadingMode","auto")
        terms=matches(clean,detail.get("readingTech",True)) if mode!="off" else []
        spoken = japanese_reading.prepare(clean, {"mode":mode,"terms":terms,
            "numbers":detail.get('readingNumbers',True),"context":detail.get('readingContext',True)},
            dialect=detail.get('ttsTone',True) and (regional or accented),
            wait=True, cancel=job.cancelled)["spoken"]
        # Protect code tokens during substitution, then omit markdown punctuation.
        spoken = re.sub(r"[*#\x60]+", "", spoken).strip() or text
        if session and self.uses_auxiliary(detail):
            from . import extended_voice
            return extended_voice.synthesize(session,job,spoken,voice,detail,role)
        with self.speaker.lock:
            job.check()
            with self.guard:
                self.active = job
            try:
                self.speaker.prepare(TTS, MODELS["tts"]["decoder"], VOICES[voice])
                job.check()
                data = self.speaker.render(spoken)
                job.check()
                return data
            except BaseException:
                self.speaker.close()
                raise
            finally:
                with self.guard:
                    self.active = None
                self.tts_last = time.monotonic()
                if self.purge_seconds==0 and self.tts_last>=self.hold_tts:
                    self.speaker.close()

    def interrupt(self, job):
        with self.guard:
            if self.active is job:
                proc = self.speaker.proc
                if proc and proc.poll() is None:
                    proc.terminate()

    def release(self, force=False):
        # A speech request in progress owns its own handle until it completes.
        if self.speaker.lock.acquire(blocking=force):
            try:
                if force or (self.purge_seconds is not None and time.monotonic()>=self.hold_tts
                             and time.monotonic()-self.tts_last>=self.purge_seconds):
                    self.speaker.close()
            finally:
                self.speaker.lock.release()
        if self.asr_lock.acquire(blocking=force):
            try:
                if self.asr and (force or (time.monotonic()>=self.hold_asr and time.monotonic()-self.asr_last>=20)):
                    self.asr.close()
                    self.asr = None
            finally:
                self.asr_lock.release()
        if force:
            engine.close()
