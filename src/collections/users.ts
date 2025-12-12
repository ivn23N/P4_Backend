import { ObjectId } from "mongodb";
import { getDB } from "../db/mongo";
import bcrypt from "bcryptjs";
import { User } from "../types/Users";

const COLLECTION = "users";

export const createUser = async (username: string, email: string, password: string) => {
  const db = getDB();

  const existing = await db.collection<User>(COLLECTION).findOne({
    $or: [{ email }, { username }],
  });

  if (existing) {
    throw new Error("Username o email ya en uso");
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const result = await db.collection(COLLECTION).insertOne({
    username,
    email,
    password: passwordHash,
    createdAt: new Date(),
  });

  return result.insertedId.toString();
};

export const validateUser = async (email: string, password: string) => {
  const db = getDB();
  const user = await db.collection<User>(COLLECTION).findOne({ email });

  if (!user) return null;

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return null;

  return user;
};

export const findUserById = async (id: string) => {
  const db = getDB();
  return db.collection<User>(COLLECTION).findOne({ _id: new ObjectId(id) });
};
