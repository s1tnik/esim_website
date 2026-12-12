export const installationDevices=['iphone','samsung','huawei','honor','xiaomi','vivo','pixel','android'] as const;
export type InstructionPart={key:string;title:string;lines:string[]};
export function instructionParts(text:string) {
 const result:InstructionPart[]=[];
 for(const line of text.split('\n').map(line=>line.trim()).filter(Boolean)) {
  if(line.startsWith('Как установить eSIM'))continue;
  const method=line.match(/^Способ\s+(\d)\.\s*(.+)$/);
  const heading=method?{key:method[1]==='1'?'button':method[1]==='2'?'qr':'manual',title:method[2]}:({
   'Перед установкой':{key:'before',title:line},'Завершите настройку':{key:'finish',title:line},'После установки':{key:'after',title:line},'Подключите интернет по прилёте':{key:'arrival',title:line},
  } as Record<string,{key:string;title:string}>)[line];
  if(heading)result.push({...heading,lines:[]});else if(result.length)result.at(-1)!.lines.push(line);
 }
 return result;
}
