function field(value:unknown,key:string):unknown {
  return value!==null && typeof value==='object' && key in value?Reflect.get(value,key):undefined;
}

// Prisma 7 adapters wrap SQLSTATE in meta.driverAdapterError.cause.originalCode.
export function databaseErrorCode(error:unknown):string|undefined {
  const meta=field(error,'meta');
  const adapter=field(meta,'driverAdapterError');
  const code=field(meta,'code') ?? field(field(adapter,'cause'),'originalCode') ?? field(error,'code');
  return typeof code==='string'?code:undefined;
}
