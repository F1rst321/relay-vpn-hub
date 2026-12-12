const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
async function main(){
  const project=path.resolve(__dirname,'..');
  const source=path.join(project,'release','build','Relay.exe');
  const folder=path.join(project,'Приложение');
  const target=path.join(folder,'Relay.exe');
  await fs.mkdir(folder,{recursive:true});
  if((await fs.readdir(folder)).some(name=>name!=='Relay.exe'))throw new Error('В папке готового приложения найдены другие файлы. Ничего не удалено.');
  await fs.copyFile(source,target);
  const [a,b]=await Promise.all([fs.readFile(source),fs.readFile(target)]);
  if(crypto.createHash('sha256').update(a).digest('hex')!==crypto.createHash('sha256').update(b).digest('hex'))throw new Error('Сборка скопирована не полностью.');
  if((await fs.readdir(folder)).length!==1)throw new Error('Папка запуска должна содержать только Relay.exe.');
  console.log('Готово: Приложение/Relay.exe — один файл для запуска.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
