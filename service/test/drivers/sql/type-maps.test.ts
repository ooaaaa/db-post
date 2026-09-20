/**
 * dataType 规范化映射单测
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { postgresTypeName } from '../../../src/drivers/sql/type-maps/postgres.js'
import { mysqlTypeName } from '../../../src/drivers/sql/type-maps/mysql.js'
import { mssqlTypeName } from '../../../src/drivers/sql/type-maps/mssql.js'
import { oracleTypeName } from '../../../src/drivers/sql/type-maps/oracle.js'

describe('postgresTypeName', () => {
  const cases: [number, string][] = [
    [16, 'boolean'],
    [20, 'bigint'],
    [21, 'smallint'],
    [23, 'integer'],
    [25, 'text'],
    [700, 'real'],
    [701, 'double precision'],
    [1043, 'varchar'],
    [1082, 'date'],
    [1114, 'timestamp'],
    [1184, 'timestamptz'],
    [1700, 'numeric'],
    [2950, 'uuid'],
    [114, 'json'],
    [3802, 'jsonb'],
    [17, 'bytea'],
    [1007, 'integer[]'],
  ]

  for (const [oid, expected] of cases) {
    it(`OID ${oid} 映射为 ${expected}`, () => {
      assert.equal(postgresTypeName(oid), expected)
    })
  }

  it('未命中的 OID 返回原始数字字符串', () => {
    assert.equal(postgresTypeName(999999), '999999')
  })

  it('undefined 返回 unknown', () => {
    assert.equal(postgresTypeName(undefined), 'unknown')
    assert.equal(postgresTypeName(null), 'unknown')
  })
})

describe('mysqlTypeName', () => {
  const cases: [number, string][] = [
    [1, 'tinyint'],
    [2, 'smallint'],
    [3, 'int'],
    [4, 'float'],
    [5, 'double'],
    [8, 'bigint'],
    [10, 'date'],
    [12, 'datetime'],
    [7, 'timestamp'],
    [16, 'bit'],
    [245, 'json'],
    [246, 'decimal'],
    [252, 'blob'],
    [253, 'varchar'],
    [254, 'char'],
    [255, 'geometry'],
  ]

  for (const [type, expected] of cases) {
    it(`类型 ${type} 映射为 ${expected}`, () => {
      assert.equal(mysqlTypeName(type), expected)
    })
  }

  it('未命中返回原始数字字符串', () => {
    assert.equal(mysqlTypeName(200), '200')
  })

  it('undefined 返回 unknown', () => {
    assert.equal(mysqlTypeName(undefined), 'unknown')
  })
})

describe('mssqlTypeName', () => {
  it('从构造函数取名字并小写', () => {
    function VarChar() {}
    assert.equal(mssqlTypeName(VarChar), 'varchar')
  })

  it('解析被字符串化的构造函数形式', () => {
    assert.equal(mssqlTypeName('[Function: VarChar]'), 'varchar')
    assert.equal(mssqlTypeName('[Function: NVarChar]'), 'nvarchar')
  })

  it('字符串输入直接归一化', () => {
    assert.equal(mssqlTypeName('Int'), 'int')
    assert.equal(mssqlTypeName('DateTime2'), 'datetime2')
    assert.equal(mssqlTypeName('UniqueIdentifier'), 'uniqueidentifier')
  })

  it('Variant 映射为 sql_variant', () => {
    assert.equal(mssqlTypeName('Variant'), 'sql_variant')
  })

  it('对象含 name 字段时取 name', () => {
    assert.equal(mssqlTypeName({ name: 'Decimal' }), 'decimal')
  })

  it('未知类型保留小写形式', () => {
    assert.equal(mssqlTypeName('SomeCustomType'), 'somecustomtype')
  })

  it('undefined 返回 unknown', () => {
    assert.equal(mssqlTypeName(undefined), 'unknown')
    assert.equal(mssqlTypeName(null), 'unknown')
  })
})

describe('oracleTypeName', () => {
  const cases: [number, string][] = [
    [2001, 'VARCHAR2'],
    [2002, 'NUMBER'],
    [2004, 'DATE'],
    [2008, 'CHAR'],
    [2011, 'CLOB'],
    [2012, 'BLOB'],
    [2014, 'TIMESTAMP'],
    [2022, 'NVARCHAR2'],
    [2024, 'BOOLEAN'],
    [2026, 'JSON'],
  ]

  for (const [dbType, expected] of cases) {
    it(`dbType ${dbType} 映射为 ${expected}`, () => {
      assert.equal(oracleTypeName(dbType), expected)
    })
  }

  it('保持大写形式', () => {
    assert.equal(oracleTypeName(2001), oracleTypeName(2001).toUpperCase())
  })

  it('未命中返回原始数字字符串', () => {
    assert.equal(oracleTypeName(9999), '9999')
  })

  it('undefined 返回 UNKNOWN', () => {
    assert.equal(oracleTypeName(undefined), 'UNKNOWN')
  })
})
