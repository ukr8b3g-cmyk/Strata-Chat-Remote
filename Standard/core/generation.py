"""Daily-chat generation rules. Shared by preview, speech and final request."""
import re

def preset(model,thinking=False,visual=False,voice=False):
    name=re.sub(r'[_ /:]+','-',model.lower())
    q=re.search(r'qwen-?3[.-]5-(0[.-]8|2|4|9|27|35)b\b',name)
    def values(t,p,k,repeat=0):
        return dict(temperature=t,topP=p,topK=k,repeatPenalty=repeat,minP=0)
    if re.search(r'(^|-)(base|embedding|reranker|coder|audio|vl)(-|$)',name):return values(.7,.9,0)
    if re.search(r'lfm-?3-1[.-]7b',name):return values(.1,1,50,1.1)
    if re.search(r'lfm-?2[.-]5-1[.-]2b',name) and 'thinking' not in name:return values(.1,1,50,1.05)
    if q and q[1] in ('2','0.8','0-8'):
        if thinking:return values(.6 if visual else 1,.95,20)
        if visual:return values(.7,.8,20)
        if voice and q[1]=='2':return values(.7,.85,20,1.1)
        return values(1,1,20)
    if q or re.search(r'qwen-?(3[.-]8-27b|4-35b)',name):
        return values(1,.95,20) if thinking else values(.7,.8,20)
    if re.search(r'qwen-?3-\d',name):
        return values(.6,.95,20) if 'thinking' in name or (thinking and 'instruct' not in name) else values(.7,.8,20)
    if re.search(r'gemma-?4(?:[.-]|$)',name):return values(1,.95,64)
    return values(.7,.9,0)

def profiles(model):
    return {mode:preset(model,think,visual,voice)
            for mode,think,visual,voice in [('normal',False,False,False),('voice',False,False,True),
                                             ('vision',False,True,False),('thinking',True,False,False),
                                             ('thinkingVision',True,True,False)]}

def apply(prefs,model,voice=False,visual=False):
    if not prefs['samplingAuto']:return prefs
    return {**prefs,**preset(model,prefs['reasoning'] not in ('off','auto'),visual,voice)}
