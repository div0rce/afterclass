import json,struct,sys,numpy as np
from ai_edge_litert import schema_py_generated as S
names={v:k for k,v in vars(S.BuiltinOperator).items() if not k.startswith('_')}
def load(f):
    m=S.ModelT.InitFromObj(S.Model.GetRootAsModel(open(f,'rb').read(),0)); return m,m.subgraphs[0]
blob=bytearray()
def put(a):
    while len(blob)%4: blob.append(0)
    at=len(blob); blob.extend(a.tobytes()); return at
def net(f,outs=None,quant=True):
    m,g=load(f); const={}; alias={}
    def buf(i):
        t=g.tensors[i]; d=m.buffers[t.buffer].data
        if d is None or len(d)==0: return None
        return np.frombuffer(bytes(d),{0:'<f4',1:'<f2',2:'<i4'}[t.type]).reshape(t.shape if t.shape is not None else [])
    for i in range(len(g.tensors)):
        b=buf(i)
        if b is not None: const[i]=b
    ids={}
    def tid(i):
        i=alias.get(i,i)
        return ids.setdefault(i,len(ids))
    inp=tid(g.inputs[0]); ops=[]
    def weights(w): # [out..., ] float -> int8 per last axis = out channel
        w=w.astype('f4')
        if not quant: return dict(w=put(w.ravel()))
        ax=tuple(range(w.ndim-1)); s=np.abs(w).max(axis=ax)/127; s[s==0]=1
        return dict(w=put(np.clip(np.round(w/s),-127,127).astype('i1').ravel()),q=put(s.astype('f4')))
    for o in g.operators:
        n=names[max(m.operatorCodes[o.opcodeIndex].builtinCode,m.operatorCodes[o.opcodeIndex].deprecatedBuiltinCode)]
        I=list(o.inputs); O=o.outputs[0]; op=o.builtinOptions; sh=lambda i:[int(x) for x in g.tensors[i].shape]
        if n=='DEQUANTIZE': const[O]=const[I[0]].astype('f4'); continue
        R=getattr(op,'fusedActivationFunction',0) or 0; assert R in(0,1),R
        def spatial(k,s,pad,inn,out): # offsets before
            r=[]
            for d in (0,1):
                t=max((out[d+1]-1)*s[d]+k[d]-inn[d+1],0) if pad==0 else 0; r.append(t//2)
            return r
        if n=='CONV_2D':
            w=const[I[1]]; s=[op.strideH,op.strideW]; k=w.shape[1:3]
            e=dict(k='conv',i=tid(I[0]),c=[int(w.shape[3]),int(w.shape[0])],f=[int(x) for x in k],s=int(s[0]),p=spatial(k,s,op.padding,sh(I[0]),sh(O)),**weights(w.transpose(1,2,3,0)),b=put(const[I[2]].astype('f4')))
        elif n=='DEPTHWISE_CONV_2D':
            w=const[I[1]]; s=[op.strideH,op.strideW]; k=w.shape[1:3]; assert op.depthMultiplier==1
            e=dict(k='deep',i=tid(I[0]),f=[int(x) for x in k],s=int(s[0]),p=spatial(k,s,op.padding,sh(I[0]),sh(O)),**weights(w[0]),b=put(const[I[2]].astype('f4')))
        elif n=='TRANSPOSE_CONV':
            w=const[I[1]]; assert w.shape[1:3]==(2,2) and op.strideH==2
            e=dict(k='twice',i=tid(I[2]),c=[int(w.shape[3]),int(w.shape[0])],**weights(w.transpose(1,2,3,0)),b=put(const[I[3]].astype('f4')) if len(I)>3 else None)
        elif n in('ADD','MUL'):
            a,b=I
            if a in const: a,b=b,a
            if b in const: e=dict(k=n.lower(),i=tid(a),v=put(const[b].astype('f4').ravel())); assert const[b].size==sh(a)[-1]
            else: e=dict(k=n.lower(),i=tid(a),j=tid(b))
        elif n=='PRELU':
            al=const[I[1]].astype('f4').ravel(); assert al.size==sh(I[0])[-1]; e=dict(k='prelu',i=tid(I[0]),v=put(al))
        elif n=='RELU': e=dict(k='relu',i=tid(I[0]))
        elif n=='MAX_POOL_2D': assert op.filterHeight==2 and op.strideH==2; e=dict(k='pool',i=tid(I[0]))
        elif n=='PAD':
            p=const[I[1]].tolist(); 
            if p[1]==[0,0] and p[2]==[0,0]: e=dict(k='widen',i=tid(I[0]))
            else: e=dict(k='edge',i=tid(I[0]),p=[p[1],p[2]])
        elif n=='RESIZE_BILINEAR': e=dict(k='smooth',i=tid(I[0]))
        elif n=='RESIZE_NEAREST_NEIGHBOR': e=dict(k='repeat',i=tid(I[0]))
        elif n=='RESHAPE': e=dict(k='shape',i=tid(I[0]))
        elif n=='TRANSPOSE': e=dict(k='turn',i=tid(I[0]),p=const[I[1]].tolist())
        elif n=='SOFTMAX': e=dict(k='soft',i=tid(I[0]))
        elif n=='SUM': assert const[I[1]].ravel().tolist()==[2]; e=dict(k='sum',i=tid(I[0]))
        elif n=='CONCATENATION': e=dict(k='join',i=tid(I[0]),j=tid(I[1]),a=int(op.axis)); assert len(I)==2
        elif n=='LOGISTIC': e=dict(k='sigmoid',i=tid(I[0]))
        else: raise Exception(n)
        if R: e['r']=1
        e['o']=tid(O); e['z']=sh(O); ops.append(e)
    want=[ids[i] for i in (g.outputs if outs is None else [g.outputs[x] for x in outs])]
    # drop what no answer needs
    need=set(want); keep=[]
    for e in reversed(ops):
        if e['o'] in need: keep.append(e); need|={e[x] for x in 'ij' if x in e}
    return dict(input=inp,size=[int(x) for x in g.tensors[g.inputs[0]].shape],out=want,ops=keep[::-1])
if __name__=='__main__':
    q=sys.argv[2]!='float'
    nets=dict(find=net('lm/face_detector.tflite',quant=q),points=net('lm/face_landmarks_detector.tflite',outs=[0,1],quant=q),parts=net('selfie_multiclass_256x256.tflite',quant=q))
    h=json.dumps(nets,separators=(',',':')).encode(); h+=b' '*(-len(h)%4)
    open(sys.argv[1],'wb').write(struct.pack('<I',len(h))+h+blob); print(len(h),len(blob),{k:len(v['ops']) for k,v in nets.items()})
