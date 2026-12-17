export class Cloud {
 constructor(url,key){const u=new URL(url.trim());if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||!u.hostname.endsWith('.supabase.co'))throw Error('請輸入 HTTPS Supabase Project URL（https://xxxxx.supabase.co）');if(!key.trim())throw Error('請輸入 Publishable / anon key');if(key.startsWith('sb_secret_'))throw Error('不可使用 secret key');try{if(JSON.parse(atob(key.split('.')[1])).role==='service_role')throw Error('不可使用 service_role key')}catch(e){if(e.message==='不可使用 service_role key')throw e}this.url=u.origin;this.key=key.trim();this.session=null}
 async req(path,method='GET',body=null,auth=true){let h={apikey:this.key,'Content-Type':'application/json'};if(auth){if(!this.session)throw Error('請先登入雲端');h.Authorization='Bearer '+this.session.access_token}let r=await fetch(this.url+path,{method,headers:h,...(body?{body:JSON.stringify(body)}:{})});let data=await r.json().catch(()=>null);if(!r.ok)throw Error('雲端操作失敗 ('+r.status+')：'+(data?.message||data?.msg||data?.error_description||'請檢查設定與連線'));return data}
 async login(email,password){this.session=await this.req('/auth/v1/token?grant_type=password','POST',{email,password},false);if(!this.session?.user?.id||!this.session?.access_token)throw Error('登入失敗');return this.session.user.email}
 async list(){return await this.req('/rest/v1/robbit_backups?select=id,created_at,label&order=created_at.desc&limit=100')}
 async backup(data,label){return await this.req('/rest/v1/robbit_backups','POST',{user_id:this.session.user.id,label,data})}
 async restore(id){const rows=await this.req('/rest/v1/robbit_backups?select=data&id=eq.'+encodeURIComponent(id));if(rows?.length!==1)throw Error('找不到備份');return rows[0].data}
 logout(){this.session=null}
}
