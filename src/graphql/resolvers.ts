import { IResolvers } from "@graphql-tools/utils";
import { ObjectId } from "mongodb";
import { GraphQLScalarType, Kind } from "graphql";
import { getDB } from "../db/mongo";
import { createUser, validateUser, findUserById } from "../collections/users";
import { signToken } from "../auth";
import { Project as ProjectType } from "../types/Projects";
import { Task as TaskType } from "../types/Tasks";
import { User as UserType } from "../types/Users";

const USERS_COLLECTION = "users";
const PROJECTS_COLLECTION = "projects";
const TASKS_COLLECTION = "tasks";

//Helpers
const esOwner = (project: ProjectType, user: UserType) =>
  project.owner.toString() === user._id.toString();

const esMiembro = (project: ProjectType, user: UserType) =>
  project.members.some((m) => m.toString() === user._id.toString());



//ScalarDaet
const DateScalar = new GraphQLScalarType({
  name: "Date",
  serialize(value) {
    if (value instanceof Date) return value.toISOString();
    return new Date(value as any).toISOString();
  },
  parseValue(value) {
    return new Date(value as any);
  },
  parseLiteral(ast) {
    if (ast.kind === Kind.STRING) return new Date(ast.value);
    return null;
  },
});




//Resolvers
export const resolvers: IResolvers = {
  Date: DateScalar,

  Query: {
    myProjects: async (_, __, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const userId = new ObjectId(user._id);

      return db
        .collection(PROJECTS_COLLECTION)
        .find({
          $or: [{ owner: userId }, { members: userId }],
        })
        .toArray();
    },

    projectDetails: async (_, { projectId }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const projId = new ObjectId(projectId);

      const project = (await db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projId })) as ProjectType | null;

      if (!project) throw new Error("El proyecto no existe");

      const currentUser = user as UserType;
      if (!esOwner(project, currentUser) && !esMiembro(project, currentUser)) {
        throw new Error("No tienes acceso a este proyecto");
      }

      return project;
    },

    users: async (_, __, { user }) => {
      if (!user) throw new Error("No autenticado");
      const db = getDB();
      return db.collection(USERS_COLLECTION).find().toArray();
    },
  },



  //tipos
  Project: {
    owner: async (parent: ProjectType) => {
      const db = getDB();
      return db
        .collection(USERS_COLLECTION)
        .findOne({ _id: new ObjectId(parent.owner) });
    },

    members: async (parent: ProjectType) => {
      const db = getDB();
      if (!parent.members || parent.members.length === 0) return [];

      const ids = parent.members.map((id) => new ObjectId(id));
      return db
        .collection(USERS_COLLECTION)
        .find({ _id: { $in: ids } })
        .toArray();
    },

    tasks: async (parent: ProjectType) => {
      const db = getDB();
      return db
        .collection(TASKS_COLLECTION)
        .find({ projectId: parent._id })
        .toArray();
    },
  },

  Task: {
    project: async (parent: TaskType) => {
      const db = getDB();
      return db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: new ObjectId(parent.projectId) });
    },

    assignedTo: async (parent: TaskType) => {
      if (!parent.assignedTo) return null;
      const db = getDB();
      return db
        .collection(USERS_COLLECTION)
        .findOne({ _id: new ObjectId(parent.assignedTo) });
    },
  },


  //mutaciones
  Mutation: {

    register: async (_, { input }) => {
      const { username, email, password } = input;
      const userId = await createUser(username, email, password);
      const token = signToken(userId);
      const user = await findUserById(userId);

      return { token, user };
    },

    login: async (_, { input }) => {
      const { email, password } = input;
      const user = await validateUser(email, password);
      if (!user) throw new Error("Credenciales no validas");

      const token = signToken(user._id.toString());
      return { token, user };
    },

    createProject: async (_, { input }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const ownerId = new ObjectId(user._id);

      const startDate = new Date(input.startDate);
      const endDate = new Date(input.endDate);
      if (endDate <= startDate) {
        throw new Error("endDate no valida");
      }

      const members = (input.memberIds || []).map(
        (id: string) => new ObjectId(id)
      );

      const result = await db.collection(PROJECTS_COLLECTION).insertOne({
        name: input.name,
        description: input.description || "",
        startDate,
        endDate,
        owner: ownerId,
        members,
      });

      return {
        _id: result.insertedId,
        name: input.name,
        description: input.description || "",
        startDate,
        endDate,
        owner: ownerId,
        members,
      };
    },

    updateProject: async (_, { id, input }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const projectId = new ObjectId(id);

      const project = (await db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projectId })) as ProjectType | null;

      if (!project) throw new Error("El proyecto no existe");
      if (!esOwner(project, user as UserType)) {
        throw new Error("No tienes permisos");
      }

      const updateFields: Record<string, any> = {};

      if (input.name !== undefined) updateFields.name = input.name;
      if (input.description !== undefined)
        updateFields.description = input.description;

      if (input.startDate !== undefined || input.endDate !== undefined) {
        const newStart = input.startDate ?? project.startDate;
        const newEnd = input.endDate ?? project.endDate;

        const start = new Date(newStart);
        const end = new Date(newEnd);

        if (end <= start) {
          throw new Error("endDate no valida");
        }

        updateFields.startDate = start;
        updateFields.endDate = end;
      }

      await db
        .collection(PROJECTS_COLLECTION)
        .updateOne({ _id: projectId }, { $set: updateFields });

      return db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projectId });
    },

    addMember: async (_, { projectId, userId }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const projId = new ObjectId(projectId);

      const project = (await db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projId })) as ProjectType | null;

      if (!project) throw new Error("Proyecto no encontrado");
      if (!esOwner(project, user as UserType)) {
        throw new Error("No tienes permisos");
      }

      await db.collection(PROJECTS_COLLECTION).updateOne(
        { _id: projId },
        { $addToSet: { members: new ObjectId(userId) } }
      );

      return db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projId });
    },

    //tasks
    createTask: async (_, { projectId, input }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const projId = new ObjectId(projectId);

      const project = (await db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projId })) as ProjectType | null;

      if (!project) throw new Error("Proyecto no encontrado");

      const currentUser = user as UserType;
      if (!esOwner(project, currentUser) && !esMiembro(project, currentUser)) {
        throw new Error("No perteneces a este proyecto");
      }

      const assignedTo = input.assignedTo
        ? new ObjectId(input.assignedTo)
        : undefined;

      const dueDate = input.dueDate ? new Date(input.dueDate) : undefined;

      const doc: Partial<TaskType> = {
        title: input.title,
        projectId: projId,
        assignedTo,
        status: "PENDING",
        priority: input.priority,
        ...(dueDate ? { dueDate } : {}),
      };

      const result = await db.collection(TASKS_COLLECTION).insertOne(doc);

      return { _id: result.insertedId, ...doc };
    },

    updateTaskStatus: async (_, { taskId, status }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const taskObjectId = new ObjectId(taskId);

      const task = (await db
        .collection(TASKS_COLLECTION)
        .findOne({ _id: taskObjectId })) as TaskType | null;

      if (!task) throw new Error("Tarea no encontrada");

      const project = (await db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: task.projectId })) as ProjectType | null;

      if (!project) throw new Error("Proyecto no encontrado");

      const currentUser = user as UserType;
      if (!esOwner(project, currentUser) && !esMiembro(project, currentUser)) {
        throw new Error("No tienes permisos");
      }

      await db
        .collection(TASKS_COLLECTION)
        .updateOne({ _id: taskObjectId }, { $set: { status } });

      return db
        .collection(TASKS_COLLECTION)
        .findOne({ _id: taskObjectId });
    },

    deleteProject: async (_, { id }, { user }) => {
      if (!user) throw new Error("No autenticado");

      const db = getDB();
      const projId = new ObjectId(id);

      const project = (await db
        .collection(PROJECTS_COLLECTION)
        .findOne({ _id: projId })) as ProjectType | null;

      if (!project) throw new Error("Proyecto no encontrado");
      if (!esOwner(project, user as UserType)) {
        throw new Error("No tienes permisos");
      }

      await db.collection(TASKS_COLLECTION).deleteMany({ projectId: projId });
      const result = await db
        .collection(PROJECTS_COLLECTION)
        .deleteOne({ _id: projId });

      return result.deletedCount === 1;
    },
  },
};