import { describe,it,expect } from 'vitest';
import { parsePilotSend,selection } from '../pilotDto';
import { pilotTransport } from '../pilotTransport';
const parse = (kind: string,payload: any) => parsePilotSend({clientRequestId:'req-1',kind,payload});
const reply = {type:'reply',displayText:'Escolher',id:'opcao'};
const button = {title:'Selecione',buttons:[reply]};
const list = {title:'Lista',description:'Assuntos',buttonText:'Abrir',sections:[{title:'Ajuda',rows:[{title:'Opção',rowId:'campo'}]}]};
const image = 'data:image/jpeg;base64,/9j/';
describe('DTO técnico',() => {
    it('hash canônico: ordem de chaves é irrelevante, texto e ordem de opções não são',() => {
        expect(parse('buttons',button).hash).toBe(parse('buttons',{buttons:[{id:'opcao',type:'reply',displayText:'Escolher'}],title:'Selecione'}).hash);
        expect(parse('text',{text:'a'}).hash).not.toBe(parse('text',{text:'b'}).hash);
        const b2={...reply,id:'segundo',displayText:'Outro'};
        expect(parse('buttons',{...button,buttons:[reply,b2]}).hash).not.toBe(parse('buttons',{...button,buttons:[b2,reply]}).hash);
    });
    it('descreve opções válidas de reply, lista, mídia e carrossel',() => {
        expect(parse('buttons',button).optionIds).toEqual(['opcao']);
        expect(parse('list',list).optionIds).toEqual(['campo']);
        expect(parse('media',{...button,mediaType:'image',mediaUrl:image}).optionIds).toEqual(['opcao']);
        const card = {body:'Oferta',imageUrl:image,buttons:[reply]};
        expect(parse('carousel',{body:'Opções',cards:[card]}).required).toEqual(['carousel','media']);
        expect(()=>parse('carousel',{body:'Opções',cards:[card,card]})).toThrow();
    });
    it('permite CTAs sem misturar com reply; rejeita Pix e destinos explícitos',() => {
        const url={type:'url',displayText:'Abrir',url:'https://example.org'};
        expect(parse('buttons',{...button,buttons:[url,{type:'copy',copyCode:'ABC',displayText:'Copiar'},{type:'call',phoneNumber:'+5511999999999',displayText:'Ligar'}]}).optionIds).toEqual([]);
        for (const p of [{...button,number:'123'},{...button,buttons:[reply,url]},{...button,buttons:[{...reply,number:'123'}]},{...button,buttons:[{...url,type:'pix'}]}]) expect(()=>parse('buttons',p)).toThrow();
        expect(()=>parse('text',{text:'Oi',to:'123'})).toThrow();
    });
    it.each(['https://example.org/photo','file:///photo','data:image/jpeg;base64,AAAA', 'data:video/mp4;base64,AAAA'])('rejeita mídia incompatível ou remota',mediaUrl=>expect(()=>parse('media',{...button,mediaType:'image',mediaUrl})).toThrow());
    it('rejeita imagem maior que 2 MiB',()=>expect(()=>parse('media',{...button,mediaType:'image',mediaUrl:'data:image/jpeg;base64,'+'A'.repeat(2800000)})).toThrow());
    it('configuração é opt-in explícita e não permite instâncias arbitrárias',()=>{
        expect(selection({technical:true,provider:'evolution',features:[]}).features).toEqual([]);
        for(const body of [{technical:false},{features:['bogus']},{instance:'outra'}]) expect(()=>selection({provider:'evolution',features:['text'],technical:true,...body})).toThrow();
        expect(()=>pilotTransport({EVO_PILOT_URL:'https://example.org',EVO_PILOT_INSTANCE:'principal',EVO_PILOT_TOKEN:'test',EVO_PILOT_WEBHOOK_SECRET:'test'})).toThrow();
    });
});
