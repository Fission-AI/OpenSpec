import json,sys,re
for f in sys.argv[1:]:
    cmds=[];den=[];res=None;writes=[]
    for line in open(f):
        try: e=json.loads(line)
        except: continue
        if e.get('type')=='assistant':
            for c in e['message'].get('content',[]):
                if c.get('type')=='tool_use':
                    i=c['input']
                    if c['name']=='Bash': cmds.append(i.get('command','')[:230])
                    elif c['name'] in('Write','Edit'): writes.append(i.get('file_path',''))
                    elif c['name']=='Skill': cmds.append('[Skill] '+str(i.get('skill')))
        if e.get('type')=='result': res=e
    print('=====',f.split('/')[-1])
    for c in cmds: print('  $',c.replace('\n',' ⏎ '))
    for w in writes: print('  W',w)
    if res:
        print('  turns',res.get('num_turns'),'cost',round(res.get('total_cost_usd',0),2),'denials',len(res.get('permission_denials',[])))
        for d in res.get('permission_denials',[]): print('   DENIED',d.get('tool_name'),json.dumps(d.get('tool_input'))[:200])
        print('  RESULT:',(res.get('result') or '')[:900])
