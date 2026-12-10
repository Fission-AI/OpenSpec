#!/usr/bin/env python3
"""Summarise a Claude stream-json or Codex --json transcript.
usage: trace.py <file.jsonl> [--full]"""
import json, sys, re
def load(p):
    out=[]
    for line in open(p, errors='replace'):
        line=line.strip()
        if not line: continue
        try: out.append(json.loads(line))
        except Exception: pass
    return out
def summarise(p):
    ev=load(p); r={'file':p,'tools':[],'openspec':[],'git':[],'skills':[],'reads':[],'writes':[],'denied':0,'final':'','model':None}
    for e in ev:
        t=e.get('type')
        if t=='system' and e.get('subtype')=='init':
            r['model']=e.get('model'); r['init_skills']=e.get('skills')
        if t=='assistant':
            u=e['message'].get('usage') or {}
            ctx=u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0)
            if ctx:
                r.setdefault('first_ctx',ctx); r['last_ctx']=ctx
            for c in e['message'].get('content',[]):
                if c.get('type')=='tool_use':
                    n=c['name']; i=c.get('input',{}); r['tools'].append(n)
                    if n=='Bash':
                        cmd=i.get('command','')
                        for part in re.split(r'&&|;|\|\||\n', cmd):
                            part=part.strip()
                            if re.match(r'(cd [^ ]+ *)?openspec\b', part) or part.startswith('openspec'): r['openspec'].append(part[:230])
                            elif re.match(r'git\b', part): r['git'].append(part[:230])
                        r.setdefault('bash',[]).append(cmd[:300])
                    elif n=='Skill': r['skills'].append(i.get('skill') or i.get('command'))
                    elif n=='Read': r['reads'].append(i.get('file_path'))
                    elif n in('Write','Edit'): r['writes'].append(i.get('file_path'))
        if t=='user':
            c=e['message'].get('content')
            if isinstance(c,list):
                for x in c:
                    if x.get('type')=='tool_result' and x.get('is_error'):
                        txt=json.dumps(x.get('content'))[:200]
                        if 'permission' in txt.lower() or 'denied' in txt.lower(): r['denied']+=1
        if t=='result':
            r['final']=e.get('result') or ''; u=e.get('usage',{})
            r['turns']=e.get('num_turns'); r['cost']=e.get('total_cost_usd'); r['ms']=e.get('duration_ms')
            r['in']=u.get('input_tokens',0)+u.get('cache_read_input_tokens',0)+u.get('cache_creation_input_tokens',0); r['out']=u.get('output_tokens')
        # codex
        if t=='item.completed':
            it=e.get('item',{})
            if it.get('type')=='command_execution':
                cmd=it.get('command',''); r['tools'].append('shell'); r.setdefault('bash',[]).append(cmd[:300])
                m=re.search(r'openspec [^\n]*', cmd)
                if m and 'SKILL' not in cmd: r['openspec'].append(m.group(0)[:230])
                if re.search(r'\bgit\b', cmd): r['git'].append(cmd[:230])
                if 'SKILL.md' in cmd or 'references/' in cmd: r['reads'].append(cmd[:160])
            elif it.get('type')=='agent_message': r['final']=it.get('text','')
            elif it.get('type')=='file_change': r['tools'].append('patch'); r['writes']+= [c.get('path') for c in it.get('changes',[])]
        if t=='turn.completed':
            u=e.get('usage',{}); r['in']=u.get('input_tokens'); r['out']=u.get('output_tokens')
    raw=open(p,errors='replace').read()
    r['saw_external_field']='\\"external\\"' in raw or '"external"' in raw
    r['saw_resolution']='resolution' in raw
    r['roots_calls']=sum(1 for c in r['openspec'] if re.search(r'openspec roots', c))
    return r
if __name__=='__main__':
    full='--full' in sys.argv
    for p in [a for a in sys.argv[1:] if not a.startswith('--')]:
        r=summarise(p)
        print(f"== {p.split('/')[-3]}/{p.split('/')[-1]} model={r['model']} turns={r.get('turns')} tools={len(r['tools'])} openspec={len(r['openspec'])} roots={r['roots_calls']} in={r.get('in')} out={r.get('out')} cost={r.get('cost')} first_ctx={r.get('first_ctx')} last_ctx={r.get('last_ctx')} ext_field={r['saw_external_field']}")
        print('   skills:', r['skills'], '| reads:', [x.split('/')[-2]+'/'+x.split('/')[-1] if x and '/' in x else x for x in r['reads']][:12])
        if full:
            for c in r.get('bash',[]): print('   $', c.replace('\n',' ⏎ ')[:260])
            print('   writes:', r['writes'])
            print('   FINAL:', r['final'][:1500].replace('\n','\n      '))
